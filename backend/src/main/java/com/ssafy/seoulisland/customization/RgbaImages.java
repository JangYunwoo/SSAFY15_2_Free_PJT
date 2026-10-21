package com.ssafy.seoulisland.customization;

import java.awt.Graphics2D;
import java.awt.RenderingHints;
import java.awt.image.BufferedImage;
import java.awt.image.ColorModel;
import java.awt.image.Raster;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.Optional;

import javax.imageio.ImageIO;

/**
 * decal derivative · cache artifact 용 이미지 처리.
 *
 * <p>golden 비교와 무결성은 PNG 바이트가 아니라 <b>decode 한 raw RGBA 의 SHA-256</b> 으로 한다
 * (docs/api/vehicle-customization-api.md §1.2). raw RGBA 는 행 우선, 픽셀마다 R·G·B·A 8bit,
 * straight alpha 다. 브라우저 canvas {@code getImageData} 와 같은 배열이다.
 *
 * <p>디코드 전에 호출자가 {@code ImageProbe} 로 해상도를 먼저 확인해야 한다 (decompression bomb).
 */
public final class RgbaImages {

    private RgbaImages() {
    }

    /** PNG·JPEG 바이트를 디코드한다. 깨졌거나 모르는 형식이면 빈 값. */
    public static Optional<BufferedImage> decode(byte[] bytes) {
        try {
            return Optional.ofNullable(ImageIO.read(new ByteArrayInputStream(bytes)));
        } catch (IOException | RuntimeException e) {
            // 손상된 이미지는 ImageIO 가 IOException 외의 런타임 예외(IndexOutOfBounds 등)도 낸다.
            return Optional.empty();
        }
    }

    /**
     * raw RGBA 8bit 배열.
     *
     * <p>회색조 PNG 는 {@code getRGB} 를 쓰지 않고 표본을 그대로 읽는다. Java 의 회색조 색공간은
     * 선형이라 {@code getRGB} 가 sRGB 로 감마 변환해 값을 바꾸는데, 브라우저는 표본 값을 그대로 쓴다.
     */
    public static byte[] rawRgba(BufferedImage image) {
        int width = image.getWidth();
        int height = image.getHeight();
        byte[] out = new byte[width * height * 4];
        ColorModel model = image.getColorModel();
        boolean gray = model.getColorSpace().getType() == java.awt.color.ColorSpace.TYPE_GRAY
                && !(model instanceof java.awt.image.IndexColorModel);
        if (gray) {
            Raster raster = image.getRaster();
            int bands = raster.getNumBands();
            int bits = model.getComponentSize(0);
            int[] sample = new int[bands];
            int i = 0;
            for (int y = 0; y < height; y++) {
                for (int x = 0; x < width; x++) {
                    raster.getPixel(x, y, sample);
                    int g = to8(sample[0], bits);
                    int a = bands > 1 ? to8(sample[1], model.getComponentSize(1)) : 255;
                    out[i++] = (byte) g;
                    out[i++] = (byte) g;
                    out[i++] = (byte) g;
                    out[i++] = (byte) a;
                }
            }
            return out;
        }
        int[] row = new int[width];
        int i = 0;
        for (int y = 0; y < height; y++) {
            image.getRGB(0, y, width, 1, row, 0, width);
            for (int argb : row) {
                out[i++] = (byte) (argb >>> 16);
                out[i++] = (byte) (argb >>> 8);
                out[i++] = (byte) argb;
                out[i++] = (byte) (argb >>> 24);
            }
        }
        return out;
    }

    private static int to8(int sample, int bits) {
        if (bits == 8) {
            return sample & 0xFF;
        }
        if (bits > 8) {
            return (sample >>> (bits - 8)) & 0xFF;
        }
        int max = (1 << bits) - 1;
        return Math.round(sample * 255f / max);
    }

    /**
     * 표준 RGBA(TYPE_INT_ARGB, straight alpha)로 옮기고 긴 변이 {@code maxSide} 를 넘으면 비율을 지켜 줄인다.
     * JPEG 처럼 alpha 가 없으면 불투명(255)이 된다.
     */
    public static BufferedImage normalize(BufferedImage source, int maxSide) {
        int width = source.getWidth();
        int height = source.getHeight();
        int longSide = Math.max(width, height);
        int targetWidth = width;
        int targetHeight = height;
        if (longSide > maxSide) {
            double ratio = (double) maxSide / longSide;
            targetWidth = Math.max(1, (int) Math.round(width * ratio));
            targetHeight = Math.max(1, (int) Math.round(height * ratio));
        }
        BufferedImage rgba = copyToArgb(source);
        // 한 번에 많이 줄이면 bilinear 가 표본을 건너뛰어 거칠어진다. 절반씩 줄인 뒤 마지막에 맞춘다.
        while (rgba.getWidth() / 2 >= targetWidth && rgba.getHeight() / 2 >= targetHeight
                && (rgba.getWidth() != targetWidth || rgba.getHeight() != targetHeight)) {
            rgba = scale(rgba, rgba.getWidth() / 2, rgba.getHeight() / 2);
        }
        if (rgba.getWidth() != targetWidth || rgba.getHeight() != targetHeight) {
            rgba = scale(rgba, targetWidth, targetHeight);
        }
        return rgba;
    }

    private static BufferedImage copyToArgb(BufferedImage source) {
        int width = source.getWidth();
        int height = source.getHeight();
        BufferedImage out = new BufferedImage(width, height, BufferedImage.TYPE_INT_ARGB);
        byte[] raw = rawRgba(source);
        int[] row = new int[width];
        int i = 0;
        for (int y = 0; y < height; y++) {
            for (int x = 0; x < width; x++) {
                int r = raw[i++] & 0xFF;
                int g = raw[i++] & 0xFF;
                int b = raw[i++] & 0xFF;
                int a = raw[i++] & 0xFF;
                row[x] = (a << 24) | (r << 16) | (g << 8) | b;
            }
            out.setRGB(0, y, width, 1, row, 0, width);
        }
        return out;
    }

    private static BufferedImage scale(BufferedImage source, int width, int height) {
        BufferedImage out = new BufferedImage(width, height, BufferedImage.TYPE_INT_ARGB);
        Graphics2D g = out.createGraphics();
        try {
            g.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BILINEAR);
            g.setRenderingHint(RenderingHints.KEY_RENDERING, RenderingHints.VALUE_RENDER_QUALITY);
            g.drawImage(source, 0, 0, width, height, null);
        } finally {
            g.dispose();
        }
        return out;
    }

    /**
     * metadata 없는 8bit RGBA PNG.
     *
     * <p>새 {@link BufferedImage} 에서 다시 인코딩하므로 원본의 tEXt·eXIf·iCCP·gAMA 같은 청크는
     * 따라오지 않는다. Java PNG writer 는 TYPE_INT_ARGB 를 color type 6(RGBA) 8bit 로 쓴다.
     */
    public static byte[] encodePng(BufferedImage rgba) {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        try {
            if (!ImageIO.write(rgba, "png", out)) {
                throw new IllegalStateException("PNG writer 를 찾지 못했습니다");
            }
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
        return out.toByteArray();
    }

    public static String sha256(byte[] bytes) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 을 쓸 수 없습니다", e);
        }
    }
}
