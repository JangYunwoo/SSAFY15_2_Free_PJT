package com.ssafy.seoulisland;
import java.nio.*;
import java.nio.charset.StandardCharsets;
final class MarketFixtures {
    static byte[] glb(boolean external,float coordinate) {
        String doc="""
            {"asset":{"version":"2.0"},"scene":0,"scenes":[{"nodes":[0]}],"nodes":[{"mesh":0}],
            "meshes":[{"primitives":[{"attributes":{"POSITION":0}}]}],
            "accessors":[{"bufferView":0,"componentType":5126,"count":3,"type":"VEC3","min":[0,0,0],"max":[0.1,0.1,0.1]}],
            "bufferViews":[{"buffer":0,"byteOffset":0,"byteLength":36}],"buffers":[{"byteLength":36%s}]}
            """.formatted(external?",\"uri\":\"https://invalid.example/payload\"":"").strip();
        while(doc.getBytes(StandardCharsets.UTF_8).length%4!=0) doc+=" ";
        byte[] text=doc.getBytes(StandardCharsets.UTF_8); int length=12+8+text.length+8+36;
        ByteBuffer b=ByteBuffer.allocate(length).order(ByteOrder.LITTLE_ENDIAN);
        b.putInt(0x46546c67).putInt(2).putInt(length).putInt(text.length).putInt(0x4e4f534a).put(text).putInt(36).putInt(0x004e4942);
        b.putFloat(0).putFloat(0).putFloat(0).putFloat(coordinate).putFloat(0).putFloat(0).putFloat(0).putFloat(coordinate).putFloat(0);
        return b.array();
    }
}
