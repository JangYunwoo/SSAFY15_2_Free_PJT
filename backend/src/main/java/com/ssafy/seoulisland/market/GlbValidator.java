package com.ssafy.seoulisland.market;

import com.ssafy.seoulisland.mvp.ApiProblem;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HexFormat;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** GLB 구조 검사. 외부 파일/URI/확장은 허용하지 않으며 공개에는 별도 검수가 필요하다. */
@Component("marketGlbValidator")
public class GlbValidator {
    private final JsonMapper json;
    public GlbValidator(JsonMapper json) { this.json = json; }

    public String validate(byte[] bytes) {
        if (bytes.length < 28 || bytes.length > 10 * 1024 * 1024) invalid();
        ByteBuffer b = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN);
        if (b.getInt()!=0x46546C67 || b.getInt()!=2 || b.getInt()!=bytes.length) invalid();
        int length=b.getInt();
        if (length<=0 || length%4!=0 || length>b.remaining()-4 || b.getInt()!=0x4E4F534A) invalid();
        byte[] text=new byte[length]; b.get(text);
        JsonNode root;
        try { root=json.readTree(new String(text,StandardCharsets.UTF_8)); }
        catch (RuntimeException e) { throw new ApiProblem(422,"UNSAFE_ARTIFACT","GLB JSON을 해석할 수 없습니다."); }
        if (root==null || !root.isObject() || !"2.0".equals(root.path("asset").path("version").asText())
                || !root.path("meshes").isArray() || root.path("meshes").isEmpty()
                || root.path("meshes").size()>100 || root.path("nodes").size()>500) invalid();
        inspect(root,0);
        if (b.remaining()<8) invalid();
        int binaryLength=b.getInt();
        if (binaryLength<=0 || binaryLength%4!=0 || b.getInt()!=0x004E4942 || binaryLength!=b.remaining()) invalid();
        var buffers=root.path("buffers");
        if (!buffers.isArray() || buffers.size()!=1 || !buffers.get(0).path("byteLength").canConvertToInt()) invalid();
        int declared=buffers.get(0).path("byteLength").asInt();
        if (declared<=0 || declared>binaryLength || binaryLength-declared>3) invalid();
        geometry(root,ByteBuffer.wrap(bytes,b.position(),declared).slice().order(ByteOrder.LITTLE_ENDIAN),null);
        try { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes)); }
        catch (java.security.NoSuchAlgorithmException e) { throw new IllegalStateException(e); }
    }

    public void compatible(byte[] bytes,JsonNode rules) {
        ByteBuffer b=ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN);
        b.position(12); int length=b.getInt(); b.getInt();
        byte[] text=new byte[length]; b.get(text);
        JsonNode root=json.readTree(new String(text,StandardCharsets.UTF_8));
        b.getInt(); b.getInt();
        geometry(root,b.slice().order(ByteOrder.LITTLE_ENDIAN),rules.path("bounds"));
    }

    private void geometry(JsonNode root,ByteBuffer binary,JsonNode bounds) {
        // 업로드 전에 축/원점/크기를 보정해야 한다. 임의 노드 변환·애니메이션은 기능 템플릿을 침범하므로 거절한다.
        if(root.has("skins") || root.has("animations") || root.has("cameras")) invalid();
        scene(root);
        for(String array:java.util.List.of("images","textures","materials","accessors","bufferViews"))
            if(root.has(array) && !root.path(array).isArray()) invalid();
        if(root.path("images").size()>32 || root.path("textures").size()>32 || root.path("materials").size()>100) invalid();
        for(var node:root.path("nodes")) {
            if(node.has("matrix") || node.has("translation") || node.has("rotation") || node.has("scale") || node.has("weights")) invalid();
        }
        long vertices=0;
        for(var mesh:root.path("meshes")) {
            if(!mesh.path("primitives").isArray() || mesh.path("primitives").isEmpty() || mesh.has("weights")) invalid();
            for(var primitive:mesh.path("primitives")) {
                if(primitive.has("targets") || primitive.path("mode").asInt(4)!=4) invalid();
                JsonNode position=primitive.path("attributes").path("POSITION");
                if(!position.isIntegralNumber()) invalid();
                JsonNode accessor=index(root.path("accessors"),position.asInt());
                if(accessor.has("sparse") || accessor.path("componentType").asInt()!=5126 || !accessor.path("type").asText().equals("VEC3")) invalid();
                int count=accessor.path("count").asInt();
                vertices+=count;
                if(count<=0 || vertices>200000) invalid();
                JsonNode bufferView=index(root.path("bufferViews"),accessor.path("bufferView").asInt(-1));
                if(bufferView.path("buffer").asInt(-1)!=0) invalid();
                int offset=bufferView.path("byteOffset").asInt(0),length=bufferView.path("byteLength").asInt();
                int start=accessor.path("byteOffset").asInt(0),stride=bufferView.path("byteStride").asInt(12);
                if(offset<0 || length<=0 || (long)offset+length>binary.limit() || start<0 || start%4!=0 || stride<12 || stride>252 || stride%4!=0
                        || (long)start+(long)(count-1)*stride+12>length) invalid();
                for(int i=0;i<count;i++) for(int axis=0;axis<3;axis++) {
                    float value=binary.getFloat(offset+start+i*stride+axis*4);
                    if(!Float.isFinite(value)) invalid();
                    if(bounds!=null) {
                        double extent=bounds.get(axis).asDouble();
                        double min=axis==1?0:-extent/2, max=axis==1?extent:extent/2;
                        if(value<min-0.001 || value>max+0.001)
                            throw new ApiProblem(422,"INCOMPATIBLE_TEMPLATE","모델을 템플릿의 축·원점·크기에 맞춰 정규화해 주세요.");
                    }
                }
            }
        }
        // 버퍼의 모든 참조 범위를 검사한다. POSITION 이외의 속성도 경계 밖 메모리를 참조할 수 없다.
        for(var accessor:root.path("accessors")) {
            if(accessor.has("sparse")) invalid();
            var bv=index(root.path("bufferViews"),accessor.path("bufferView").asInt(-1));
            int components=switch(accessor.path("type").asText()) { case "SCALAR" -> 1; case "VEC2" -> 2; case "VEC3" -> 3; case "VEC4" -> 4; default -> 0; };
            int width=switch(accessor.path("componentType").asInt()) { case 5120,5121 -> 1; case 5122,5123 -> 2; case 5125,5126 -> 4; default -> 0; };
            long count=accessor.path("count").asLong(),offset=accessor.path("byteOffset").asLong(0);
            int element=components*width,stride=bv.path("byteStride").asInt(element);
            if(element==0 || count<1 || count>600000 || offset<0 || offset>binary.limit() || stride<element || stride>252
                    || offset+(count-1)*stride+element>bv.path("byteLength").asLong()) invalid();
        }
        for(var bv:root.path("bufferViews")) {
            long offset=bv.path("byteOffset").asLong(0),length=bv.path("byteLength").asLong();
            if(bv.path("buffer").asInt(-1)!=0 || offset<0 || length<1 || offset>binary.limit() || length>binary.limit() || offset+length>binary.limit()) invalid();
        }
        long drawVertices=0;
        java.util.Map<Integer,Long> meshDraws=new java.util.HashMap<>(); int meshIndex=0;
        for(var mesh:root.path("meshes")) {
            long before=drawVertices;
            for(var primitive:mesh.path("primitives")) {
            var position=index(root.path("accessors"),primitive.path("attributes").path("POSITION").asInt(-1));
            int count=position.path("count").asInt();
            for(var attribute:primitive.path("attributes")) index(root.path("accessors"),attribute.asInt(-1));
            if(primitive.has("material")) index(root.path("materials"),primitive.path("material").asInt(-1));
            if(primitive.has("indices")) {
                var indices=index(root.path("accessors"),primitive.path("indices").asInt(-1));
                var bv=index(root.path("bufferViews"),indices.path("bufferView").asInt(-1));
                int component=indices.path("componentType").asInt(),number=indices.path("count").asInt();
                drawVertices+=number;
                if(!indices.path("type").asText().equals("SCALAR") || !java.util.Set.of(5121,5123,5125).contains(component) || number%3!=0) invalid();
                int width=component==5121?1:component==5123?2:4;
                int start=bv.path("byteOffset").asInt(0)+indices.path("byteOffset").asInt(0),stride=bv.path("byteStride").asInt(width);
                for(int i=0;i<number;i++) {
                    int offset=start+i*stride;
                    long vertex=component==5121?Byte.toUnsignedInt(binary.get(offset)):component==5123?Short.toUnsignedInt(binary.getShort(offset)):Integer.toUnsignedLong(binary.getInt(offset));
                    if(vertex>=count) invalid();
                }
            } else { drawVertices+=count; if(count%3!=0) invalid(); }
            if(drawVertices>600000) invalid();
            }
            meshDraws.put(meshIndex++,drawVertices-before);
        }
        long instancedVertices=0;
        for(var node:root.path("nodes")) if(node.has("mesh")) {
            instancedVertices+=meshDraws.get(node.path("mesh").asInt());
            if(instancedVertices>600000) invalid();
        }
        long totalPixels=0;
        for(var image:root.path("images")) {
            var bv=index(root.path("bufferViews"),image.path("bufferView").asInt(-1));
            int offset=bv.path("byteOffset").asInt(0),length=bv.path("byteLength").asInt();
            byte[] data=new byte[length]; binary.duplicate().position(offset).get(data);
            try(var stream=new javax.imageio.stream.MemoryCacheImageInputStream(new java.io.ByteArrayInputStream(data))) {
                var readers=javax.imageio.ImageIO.getImageReaders(stream);
                if(!readers.hasNext()) invalid();
                var reader=readers.next();
                try {
                    reader.setInput(stream,true,true);
                    String format=reader.getFormatName();
                    if(!format.equalsIgnoreCase("png") && !format.equalsIgnoreCase("jpeg")) invalid();
                    String mime=format.equalsIgnoreCase("png")?"image/png":"image/jpeg";
                    if(!image.path("mimeType").asText().equals(mime)) invalid();
                    int width=reader.getWidth(0),height=reader.getHeight(0);
                    totalPixels+=(long)width*height;
                    if(width<1 || height<1 || width>4096 || height>4096 || totalPixels>16777216) invalid();
                } finally { reader.dispose(); }
            } catch(java.io.IOException e) { invalid(); }
        }
    }
    private void scene(JsonNode root) {
        var nodes=root.path("nodes"); var scenes=root.path("scenes");
        if(!nodes.isArray() || nodes.isEmpty() || nodes.size()>500 || !scenes.isArray() || scenes.isEmpty() || scenes.size()>10) invalid();
        if(root.has("scene")) index(scenes,root.path("scene").asInt(-1));
        int[] state=new int[nodes.size()],parents=new int[nodes.size()];
        for(var node:nodes) {
            if(!node.isObject()) invalid();
            if(node.has("mesh")) index(root.path("meshes"),node.path("mesh").asInt(-1));
            if(node.has("children") && !node.path("children").isArray()) invalid();
            for(var child:node.path("children")) {
                int id=child.asInt(-1); index(nodes,id); if(++parents[id]>1) invalid();
            }
        }
        for(int i=0;i<nodes.size();i++) visit(nodes,i,state,0);
        for(var scene:scenes) {
            if(!scene.path("nodes").isArray() || scene.path("nodes").isEmpty()) invalid();
            var roots=new java.util.HashSet<Integer>();
            for(var n:scene.path("nodes")) { int id=n.asInt(-1); index(nodes,id); if(parents[id]!=0 || !roots.add(id)) invalid(); }
        }
    }
    private void visit(JsonNode nodes,int id,int[] state,int depth) {
        if(state[id]==1 || depth>40) invalid();
        if(state[id]==2) return;
        state[id]=1;
        for(var child:nodes.get(id).path("children")) visit(nodes,child.asInt(),state,depth+1);
        state[id]=2;
    }
    private JsonNode index(JsonNode array,int id) {
        if(!array.isArray() || id<0 || id>=array.size()) invalid();
        return array.get(id);
    }
    private void inspect(JsonNode node,int depth) {
        if (depth>40) invalid();
        if (node.isObject()) {
            for (var entry:node.properties()) {
                if (entry.getKey().equals("uri") || entry.getKey().equals("extensions")
                        || entry.getKey().equals("extensionsRequired") || entry.getKey().equals("extensionsUsed")) invalid();
                inspect(entry.getValue(),depth+1);
            }
        } else if (node.isArray()) {
            if (node.size()>100000) invalid();
            for (var child:node) inspect(child,depth+1);
        }
    }
    private void invalid() { throw new ApiProblem(422,"UNSAFE_ARTIFACT","내장 BIN을 가진 GLB 2.0 파일만 등록할 수 있습니다. 외부 URI·확장은 금지됩니다."); }
}
