package com.ssafy.seoulisland;

import static org.assertj.core.api.Assertions.*;
import java.nio.*;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.function.UnaryOperator;
import org.junit.jupiter.api.Test;
import com.ssafy.seoulisland.market.GlbValidator;
import com.ssafy.seoulisland.mvp.ApiProblem;
import tools.jackson.databind.json.JsonMapper;

class GlbValidatorTest {
    final JsonMapper json=JsonMapper.builder().build();
    final GlbValidator validator=new GlbValidator(json);

    @Test void rejects_dangerous_and_corrupt_references_before_any_renderer_receives_them() {
        List<UnaryOperator<String>> mutations=List.of(
            s->s.replace("\"mesh\":0","\"mesh\":999"),
            s->s.replace("\"mesh\":0","\"mesh\":0,\"children\":[0]"),
            s->s.replace("\"mesh\":0","\"mesh\":0,\"scale\":[999,999,999]"),
            s->s.replace("\"POSITION\":0","\"POSITION\":999"),
            s->s.replace("\"byteOffset\":0","\"byteOffset\":-1"),
            s->s.replace("\"byteLength\":36}","\"byteLength\":2147483647}"),
            s->s.replace("\"count\":3","\"count\":600001"),
            s->s.replace("\"primitives\":[{","\"primitives\":[{\"indices\":0,"),
            s->s.replace("\"mesh\":0","\"mesh\":0,\"extensions\":{\"vendor\":{}}"),
            s->s.replace("\"buffer\":0","\"buffer\":99"),
            s->s.replace("\"bufferView\":0","\"bufferView\":-1")
        );
        for(var mutation:mutations) assertThatThrownBy(()->validator.validate(mutate(mutation))).isInstanceOfSatisfying(ApiProblem.class,e->assertThat(e.status()).isEqualTo(422));
    }
    @Test void checksum_and_actual_vertex_bounds_are_checked_instead_of_trusting_accessor_metadata() {
        byte[] valid=MarketFixtures.glb(false,0.1f);
        assertThat(validator.validate(valid)).hasSize(64).isEqualTo(validator.validate(valid));
        validator.compatible(valid,json.readTree("{\"bounds\":[0.5,0.4,0.5]}"));
        byte[] forged=MarketFixtures.glb(false,100f); // JSON min/max는 0.1이지만 실제 정점만 범위를 벗어난다.
        validator.validate(forged);
        assertThatThrownBy(()->validator.compatible(forged,json.readTree("{\"bounds\":[0.5,0.4,0.5]}")))
            .isInstanceOfSatisfying(ApiProblem.class,e->assertThat(e.status()).isEqualTo(422));
    }
    private byte[] mutate(UnaryOperator<String> mutation) {
        byte[] bytes=MarketFixtures.glb(false,0.1f); ByteBuffer original=ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN);
        int jsonLength=original.getInt(12);
        String text=mutation.apply(new String(bytes,20,jsonLength,StandardCharsets.UTF_8));
        while(text.getBytes(StandardCharsets.UTF_8).length%4!=0) text+=" ";
        byte[] body=text.getBytes(StandardCharsets.UTF_8); int length=12+8+body.length+8+36;
        ByteBuffer result=ByteBuffer.allocate(length).order(ByteOrder.LITTLE_ENDIAN);
        result.putInt(0x46546c67).putInt(2).putInt(length).putInt(body.length).putInt(0x4e4f534a).put(body);
        result.put(bytes,20+jsonLength,44); return result.array();
    }

    @Test void repeated_mesh_instances_share_the_scene_draw_budget() {
        var nodes=new java.util.ArrayList<String>(); var roots=new java.util.ArrayList<String>();
        for(int i=0;i<500;i++) { nodes.add("{\"mesh\":0}"); roots.add(Integer.toString(i)); }
        String text="{\"asset\":{\"version\":\"2.0\"},\"scene\":0,\"scenes\":[{\"nodes\":["+String.join(",",roots)+"]}],"
            +"\"nodes\":["+String.join(",",nodes)+"],\"meshes\":[{\"primitives\":[{\"attributes\":{\"POSITION\":0}}]}],"
            +"\"buffers\":[{\"byteLength\":18000}],\"bufferViews\":[{\"buffer\":0,\"byteLength\":18000}],"
            +"\"accessors\":[{\"bufferView\":0,\"componentType\":5126,\"count\":1500,\"type\":\"VEC3\"}]}";
        while(text.getBytes(StandardCharsets.UTF_8).length%4!=0) text+=" ";
        byte[] body=text.getBytes(StandardCharsets.UTF_8); int length=28+body.length+18000;
        var buffer=ByteBuffer.allocate(length).order(ByteOrder.LITTLE_ENDIAN);
        buffer.putInt(0x46546c67).putInt(2).putInt(length).putInt(body.length).putInt(0x4e4f534a).put(body);
        buffer.putInt(18000).putInt(0x004e4942);
        for(int i=0;i<4500;i++) buffer.putFloat(0.1f);
        assertThatThrownBy(()->validator.validate(buffer.array()))
            .isInstanceOfSatisfying(ApiProblem.class,e->assertThat(e.status()).isEqualTo(422));
    }

    @Test void duplicate_scene_roots_cannot_repeat_the_same_mesh_node() {
        assertThatThrownBy(()->validator.validate(mutate(s->s.replace("\"nodes\":[0]","\"nodes\":[0,0]"))))
            .isInstanceOfSatisfying(ApiProblem.class,e->assertThat(e.status()).isEqualTo(422));
    }
}
