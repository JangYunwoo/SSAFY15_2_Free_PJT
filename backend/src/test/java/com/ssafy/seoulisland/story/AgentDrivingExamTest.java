package com.ssafy.seoulisland.story;

import static org.assertj.core.api.Assertions.assertThat;
import java.util.*;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;

class AgentDrivingExamTest {
    private final JsonMapper json=JsonMapper.builder().build();
    @Test void sBendRetainsDevelopTaperOnTheServer() {
        var spec=AgentDrivingExam.SPEC;
        double start=spec.path("sCurve").path("start").asDouble(),end=spec.path("sCurve").path("end").asDouble();
        for(var point:spec.path("course")) {
            if(!point.get(3).asText().equals("s"))continue;
            double at=point.get(2).asDouble(),k=Math.max(0,Math.min(1,Math.min((at-start)/1.5,(end-at)/1.5)));
            double expected=2.2+(1.9-2.2)*k*k*(3-2*k);
            assertThat(AgentDrivingExam.nearest(point.get(0).asDouble(),point.get(1).asDouble())[2]).isCloseTo(expected,org.assertj.core.data.Offset.offset(.000001));
        }
    }
    @Test void playerExamParityForEveryRoundedNetworkFrame() throws Exception {
        try(var in=getClass().getResourceAsStream("/driving/player-parity.json")){
            for(var fixture:json.readTree(in)){
                var exam=new AgentDrivingExam(fixture.path("bay").asInt(),fixture.path("seed").asInt());
                assertThat((tools.jackson.databind.JsonNode) json.valueToTree(exam.events)).isEqualTo(fixture.path("events"));
                for(var frame:fixture.path("frames")){
                    double dt=frame.get(4).asDouble();exam.t+=dt;
                    var pose=new AgentDrivingExam.Pose(frame.get(0).asDouble(),frame.get(1).asDouble(),frame.get(2).asDouble(),true,0);
                    exam.step(pose,frame.get(3).asDouble(),dt);
                    assertThat(exam.mission).as("seed %s time %.1f",exam.seed,exam.t).isEqualTo(frame.get(5).asInt());
                    assertThat(exam.status).isEqualTo(frame.get(6).asText());
                    assertThat(exam.score).isEqualTo(frame.get(7).asInt());
                    assertThat(exam.retries).isEqualTo(frame.get(8).asInt());
                }
                assertThat(exam.status).as(fixture.path("name").asText()).isEqualTo(fixture.path("expectedStatus").asText());
            }
        }
    }
    @Test void idleTimeAndSkippedCourseCannotPass(){
        var exam=new AgentDrivingExam(0,1);
        for(int i=0;i<1802;i++)exam.accept(new AgentDrivingExam.Pose(47.5,-98.1,Math.PI,true,100L*i));
        assertThat(exam.status).isEqualTo("failed");assertThat(exam.reason).isEqualTo("time_limit");
        var jump=new AgentDrivingExam(0,1);
        jump.accept(new AgentDrivingExam.Pose(47.5,-98.1,Math.PI,true,0));
        jump.accept(new AgentDrivingExam.Pose(43.4,-94.5,Math.PI,true,100));
        assertThat(jump.status).isEqualTo("failed");assertThat(jump.reason).isEqualTo("position_jump");
    }
    @Test void gapsAreInterruptedAndStaleFramesDoNotAccumulateStopTime(){
        var exam=new AgentDrivingExam(0,1);
        exam.accept(new AgentDrivingExam.Pose(47.5,-104,Math.PI,true,100));
        exam.accept(new AgentDrivingExam.Pose(47.5,-104,Math.PI,true,100));
        assertThat(exam.held).isZero();
        exam.accept(new AgentDrivingExam.Pose(47.5,-104,Math.PI,true,2100));
        assertThat(exam.status).isEqualTo("interrupted");assertThat(exam.held).isZero();
    }
    @Test void snapshotsDoNotExposeMutableExamEvents(){
        var exam=new AgentDrivingExam(0,1);var view=exam.view();String before=json.writeValueAsString(view);
        exam.events.get(0).put("state","done");exam.marks.add(Map.of("id","off","pts",5,"why","test"));
        assertThat(json.writeValueAsString(view)).isEqualTo(before);
    }
    @Test void allBayOrientationsRequireTheWholeCar(){
        var zs=AgentDrivingExam.SPEC.path("parking").path("zs");
        for(int bay=0;bay<3;bay++){
            double z=zs.get(bay).asDouble();
            assertThat(AgentDrivingExam.parked(bay,new AgentDrivingExam.Pose(41.75,z,-Math.PI/2,true,0))).isTrue();
            assertThat(AgentDrivingExam.parked(bay,new AgentDrivingExam.Pose(41.75,z,0,true,0))).isFalse();
            assertThat(AgentDrivingExam.parked(bay,new AgentDrivingExam.Pose(42.8,z,-Math.PI/2,true,0))).isFalse();
        }
    }
}
