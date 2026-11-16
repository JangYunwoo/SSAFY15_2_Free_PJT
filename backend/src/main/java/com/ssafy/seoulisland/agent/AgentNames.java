package com.ssafy.seoulisland.agent;

import java.util.*;
import java.util.regex.Pattern;

/** Whole-name and Korean given-name vocatives; ordinary references are not calls. */
public final class AgentNames {
    private AgentNames() {}
    private static final Set<String> FAMILY = Set.of("김","이","박","최","정","강","조","윤","장","임","한","오","서","신","권","황","안","송","전","홍","유","고","문","양","손","배","백","허","남","심","노","하","곽","성","차","주","우","구","민","진","지","엄","채","원","천","방","공","현","함","변","염","여","추","도","소","석","선","설","마","길","연","위","표","명","기","반","왕","금","옥","육","인","맹","제","모","탁","국","어","은","편","용");
    public static List<String> aliases(String name) {
        if(name==null || name.isBlank())return List.of();
        String n=name.strip();List<String> out=new ArrayList<>(List.of(n));
        if(n.matches("[가-힣]{4}") && Set.of("남궁","황보","제갈","선우","독고","서문","사공","동방").contains(n.substring(0,2)))out.add(n.substring(2));
        else if(n.matches("[가-힣]{3,4}") && FAMILY.contains(n.substring(0,1)))out.add(n.substring(1));
        return List.copyOf(out);
    }
    private static Pattern pattern(String name,boolean leading) {
        String choices=String.join("|",aliases(name).stream().map(Pattern::quote).toList());
        // "야 나현 뭐해?" / "저기 나현아": a leading 야 · 저기 · 어이 (followed by a space) still calls the name.
        return Pattern.compile((leading?"^\\s*(?:(?:야|저기|어이)[\\s,，]+)?":"(?<![\\p{L}\\p{N}])")+"@?(?:"+choices+")(?:아|야|님|씨)?(?=$|[\\s,，!?？~.:])");
    }
    public static boolean addressed(String text,String name){return !aliases(name).isEmpty() && pattern(name,true).matcher(text).find();}
    public static boolean mentions(String text,String name){return !aliases(name).isEmpty() && pattern(name,false).matcher(text).find();}
    public static String strip(String text,String name){return aliases(name).isEmpty()?text.strip():pattern(name,true).matcher(text).replaceFirst("").replaceFirst("^[\\s,，!?？~.:]+","").strip();}
    /** Unknown explicit vocative: do not make the previous partner answer for an absent person. */
    public static boolean otherCall(String text,String current){
        if(addressed(text,current))return false;
        if(text.strip().matches("(?:진짜야|정말이야|아니야|뭐야|누구야|이거야|그거야|저거야|거짓말이야|무슨말이야|무슨소리야|좋은거야|그런거야|장난이야)[.!?？~\\s]*"))return false;
        var m=VOCATIVE.matcher(text.strip());
        if(!m.matches())return false;
        String stem=m.group(1),suffix=m.group(2),word=stem+suffix;
        // Everyday words with the same shape: "괜찮아", "있잖아", "최고야", "선생님", "오늘날씨".
        if(suffix.equals("아") && PREDICATE_END.indexOf(stem.charAt(stem.length()-1))>=0)return false;
        if(suffix.equals("야") && stem.endsWith("이") && hasFinal(stem.charAt(stem.length()-2)))return false;
        return !COMMON.contains(stem) && !COMMON.contains(word) && !word.matches(".*(?:날씨|솜씨|글씨|말씨|아저씨|아가씨)");
    }
    private static final Pattern VOCATIVE=Pattern.compile("@?([가-힣]{2,5})(아|야|님|씨)(?:[\\s,，!?？~.:].*|$)",Pattern.DOTALL);
    private static final String PREDICATE_END="잖찮않많좋같맞싫낫봤했았었겠싶있없갔왔됐줬났랐렀볐썼켰졌웠꼈녔짧넓높깊얇굵작";
    private static final Set<String> COMMON=Set.of("최고","다행","처음","오랜만","혼자","내일","오늘","지금","여기","거기","저기","어디","언제","나중","친구","바보","대박","진심","농담","비밀","사실","걱정","문제",
            "선생님","사장님","형님","누님","손님","고객님","회장님","부장님","팀장님","기사님","할머님","아버님","어머님","교수님","주인님","선배님","여러분");
    private static boolean hasFinal(char c){return c>='가' && c<='힣' && (c-'가')%28!=0;}
}
