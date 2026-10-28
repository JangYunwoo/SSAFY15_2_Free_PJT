package com.ssafy.seoulisland.survival;

import java.lang.management.*;
import java.nio.file.*;
import java.sql.*;
import java.util.*;
import java.util.concurrent.*;
import com.zaxxer.hikari.*;
import tools.jackson.databind.json.JsonMapper;

/** Standalone controlled workload; never connects to production DB or changes gameplay rules. */
public final class BattleServerPoolBenchmark {
    static final JsonMapper JSON=new JsonMapper();
    static double percentile(long[] data,double fraction){var copy=data.clone();Arrays.sort(copy);return copy[Math.min(copy.length-1,(int)Math.ceil(copy.length*fraction)-1)]/1e6;}
    static long gcCount(){return ManagementFactory.getGarbageCollectorMXBeans().stream().mapToLong(b->Math.max(0,b.getCollectionCount())).sum();}
    static long gcMillis(){return ManagementFactory.getGarbageCollectorMXBeans().stream().mapToLong(b->Math.max(0,b.getCollectionTime())).sum();}
    public static void main(String[] args)throws Exception{
        Object result=args.length>0&&args[0].equals("db")?database():simulation(args.length>0?Integer.parseInt(args[0]):4,args.length>1?Integer.parseInt(args[1]):600,args.length>2?Integer.parseInt(args[2]):200);
        String value=JSON.writeValueAsString(result);if(System.getenv("BENCH_OUTPUT")!=null)Files.writeString(Path.of(System.getenv("BENCH_OUTPUT")),value+"\n");
        System.out.println("BENCH_RESULT "+value);
    }
    static Object simulation(int roomCount,int measuredTicks,int warmupTicks)throws Exception{
        if(roomCount<1||measuredTicks<1||warmupTicks<1)throw new IllegalArgumentException("Positive workload sizes required");
        var rooms=new ArrayList<BattleMatch>();
        for(int k=0;k<roomCount;k++){
            var room=new BattleMatch(1000,new Random(910+k));
            for(int i=0;i<8;i++){var id=UUID.nameUUIDFromBytes((k+":"+i).getBytes(java.nio.charset.StandardCharsets.UTF_8));room.join(id,"load-"+i,JSON.readTree("{}"),null,1000);room.attach(id,"bench-"+i,1000);}
            room.start(1000);room.tick(4000);int i=0;
            for(var p:room.players.values()){p.hp=1e9;p.guns[0]=new BattleMatch.Gun(i++%3==0?"shotgun":"rifle");p.slot=0;p.ammo.put(p.gun().category,120);}
            rooms.add(room);
        }
        long checksum=0;for(int frame=0;frame<warmupTicks;frame++)checksum+=frame(rooms,4050L+frame*50,frame);
        System.gc();Thread.sleep(100);
        var bean=(com.sun.management.ThreadMXBean)ManagementFactory.getThreadMXBean();long thread=Thread.currentThread().threadId();
        if(!bean.isThreadAllocatedMemorySupported())throw new IllegalStateException("Allocation measurement unavailable");
        if(!bean.isThreadAllocatedMemoryEnabled())bean.setThreadAllocatedMemoryEnabled(true);
        if(!bean.isThreadCpuTimeSupported())throw new IllegalStateException("CPU measurement unavailable");
        if(!bean.isThreadCpuTimeEnabled())bean.setThreadCpuTimeEnabled(true);
        boolean paced=Boolean.parseBoolean(System.getenv().getOrDefault("BENCH_PACED","true"));
        long allocated=bean.getThreadAllocatedBytes(thread),gcs=gcCount(),gcTime=gcMillis(),started=System.nanoTime(),cpuStarted=bean.getCurrentThreadCpuTime();long[] ticks=new long[measuredTicks],cpuTicks=new long[measuredTicks];
        for(int frame=0;frame<ticks.length;frame++){
            long begin=System.nanoTime(),cpu=bean.getCurrentThreadCpuTime();checksum+=frame(rooms,4050L+(frame+warmupTicks)*50,frame+warmupTicks);ticks[frame]=System.nanoTime()-begin;cpuTicks[frame]=bean.getCurrentThreadCpuTime()-cpu;
            if(paced){long remaining=TimeUnit.MILLISECONDS.toNanos(50)-(System.nanoTime()-begin);if(remaining>0)TimeUnit.NANOSECONDS.sleep(remaining);}
        }
        long cpuNanos=bean.getCurrentThreadCpuTime()-cpuStarted;
        long duration=System.nanoTime()-started,bytes=bean.getThreadAllocatedBytes(thread)-allocated;
        var outcome=new ArrayList<Object>();for(var r:rooms)outcome.add(BattleMatch.map("elapsed",r.elapsed,"shots",r.players.values().stream().mapToInt(p->p.telemetry.shotsFired).sum(),"hits",r.players.values().stream().mapToInt(p->p.telemetry.shotsHit).sum(),"damage",r.players.values().stream().mapToDouble(p->p.damage).sum(),"activeBullets",r.bullets.size()));
        return BattleMatch.map("kind","controlled simulation + 8 player JSON views at 10Hz; 50ms steps; refill reserves to sustain load", "paced",paced,"rooms",roomCount,"playersPerRoom",8,"ticks",ticks.length,"wallSeconds",duration/1e9,"cpuSeconds",cpuNanos/1e9,"cpuP95Ms",percentile(cpuTicks,.95),"tickP50Ms",percentile(ticks,.5),"tickP95Ms",percentile(ticks,.95),"tickP99Ms",percentile(ticks,.99),"tickMaxMs",percentile(ticks,1),"allocatedBytes",bytes,"bytesPerTick",bytes/ticks.length,"gcCollections",gcCount()-gcs,"gcPauseMs",gcMillis()-gcTime,"wireBytes",checksum,"outcome",outcome);
    }
    static long frame(List<BattleMatch> rooms,long now,int frame)throws Exception{
        long bytes=0;
        for(var r:rooms){
            for(var p:r.players.values()){
                p.inputAt=now;p.fire=true;p.ix=frame%80<40?.25:-.25;p.iz=0;p.yaw=Math.atan2(-p.x,p.z);
                if(p.gun().magazine==0&&p.reloadUntil==0){p.ammo.put(p.gun().category,120);r.action(p.id,"reload",-1,null,null,now);}
            }
            r.tick(now);
            if(frame%2==0)for(var p:r.players.values())bytes+=JSON.writeValueAsString(r.view(p.id,now,false)).length();
        }return bytes;
    }
    static Object database()throws Exception{
        String url=Objects.requireNonNull(System.getenv("BENCH_DB_URL")),password=Objects.requireNonNull(System.getenv("BENCH_DB_PASSWORD"));
        var rows=new ArrayList<Object>();
        // Alternate ordering. Each cold-demand sample starts from its configured idle count.
        for(int min:new int[]{5,20,20,5,5,20}){
            var config=new HikariConfig();config.setJdbcUrl(url);config.setUsername("bench");config.setPassword(password);config.setMaximumPoolSize(20);config.setMinimumIdle(min);config.setConnectionTimeout(30000);config.setPoolName("bench-"+min+"-"+rows.size());
            long warmStart=System.nanoTime();
            try(var pool=new HikariDataSource(config)){
                long deadline=System.nanoTime()+TimeUnit.SECONDS.toNanos(15);while(pool.getHikariPoolMXBean().getTotalConnections()<min&&System.nanoTime()<deadline)Thread.sleep(5);
                if(pool.getHikariPoolMXBean().getTotalConnections()<min)throw new IllegalStateException("Pool did not fill");
                double warmMs=(System.nanoTime()-warmStart)/1e6;int initial=pool.getHikariPoolMXBean().getTotalConnections();
                var cold=burst(pool,50,4);var warm=burst(pool,50,4);
                rows.add(BattleMatch.map("minimumIdle",min,"maximumPoolSize",20,"initialConnections",initial,"warmupMs",warmMs,"coldDemand",cold,"warmDemand",warm));
            }
        }return BattleMatch.map("kind","isolated PostgreSQL; read-only SELECT pg_sleep(0.005); same max=20; 50 callers x4 borrows; cold and warmed demand","samples",rows);
    }
    static Object burst(HikariDataSource pool,int users,int loops)throws Exception{
        long[] acquire=new long[users*loops],total=new long[acquire.length];var start=new CountDownLatch(1);var ready=new CountDownLatch(users);long begin=System.nanoTime();
        try(var workers=Executors.newFixedThreadPool(users)){
            List<Future<?>> work=new ArrayList<>();for(int i=0;i<users;i++){int user=i;work.add(workers.submit(()->{ready.countDown();try{start.await();for(int k=0;k<loops;k++){int at=user*loops+k;long a=System.nanoTime();try(var connection=pool.getConnection()){acquire[at]=System.nanoTime()-a;connection.setReadOnly(true);try(var statement=connection.createStatement()){statement.execute("SELECT pg_sleep(0.005)");}}total[at]=System.nanoTime()-a;}}catch(Exception e){throw new RuntimeException(e);}}));}
            if(!ready.await(5,TimeUnit.SECONDS))throw new IllegalStateException("Load workers not ready");begin=System.nanoTime();start.countDown();for(var result:work)result.get(30,TimeUnit.SECONDS);
        }
        return BattleMatch.map("operations",acquire.length,"errors",0,"wallMs",(System.nanoTime()-begin)/1e6,"acquireP50Ms",percentile(acquire,.5),"acquireP95Ms",percentile(acquire,.95),"acquireP99Ms",percentile(acquire,.99),"totalP95Ms",percentile(total,.95),"connectionsAfter",pool.getHikariPoolMXBean().getTotalConnections());
    }
}
