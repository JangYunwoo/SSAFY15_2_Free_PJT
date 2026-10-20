"""Input image checks: format, MIME, size, resolution, corruption, orientation."""

from __future__ import annotations

import io
import struct
import unittest
import zlib

import conftest  # noqa: F401  (puts the worker package on sys.path)
from PIL import Image

from seoulisland_worker.inputs import (
    MAX_WORKING_SIDE_PX,
    RejectedInput,
    prepare_image,
    sniff_mime,
)
from seoulisland_worker.providers import ContentError


def encode(image: Image.Image, fmt: str, **kwargs) -> bytes:
    buffer = io.BytesIO()
    image.save(buffer, format=fmt, **kwargs)
    return buffer.getvalue()


def png(width=320, height=200, mode="RGBA", colour=(200, 40, 40, 255)) -> bytes:
    return encode(Image.new(mode, (width, height), colour if mode == "RGBA" else colour[:3]), "PNG")


def _chunk(kind: bytes, payload: bytes) -> bytes:
    return struct.pack(">I", len(payload)) + kind + payload + struct.pack(">I", zlib.crc32(kind + payload))


def png_header_only(width: int, height: int, pixels: bytes = b"") -> bytes:
    """A PNG whose IHDR claims `width`x`height` but whose IDAT holds almost nothing."""
    ihdr = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    return (b"\x89PNG\r\n\x1a\n" + _chunk(b"IHDR", ihdr)
            + _chunk(b"IDAT", zlib.compress(pixels)) + _chunk(b"IEND", b""))


class AcceptedImageTests(unittest.TestCase):
    def test_png_jpeg_and_webp_are_decoded_to_rgba(self):
        source = Image.new("RGB", (300, 200), (10, 120, 200))
        for fmt, mime in (("PNG", "image/png"), ("JPEG", "image/jpeg"), ("WEBP", "image/webp")):
            with self.subTest(fmt=fmt):
                prepared = prepare_image(encode(source, fmt), mime)
                self.assertEqual(prepared.mime_type, mime)
                self.assertEqual(prepared.image.mode, "RGBA")
                self.assertEqual(prepared.image.size, (300, 200))
                self.assertFalse(prepared.resized)

    def test_alpha_cut_out_survives(self):
        # The Hunyuan provider tells a drawing from a photo by its alpha channel.
        prepared = prepare_image(png(colour=(1, 2, 3, 0)), "image/png")
        self.assertEqual(prepared.image.getchannel("A").getextrema(), (0, 0))

    def test_palette_and_greyscale_images_become_rgba(self):
        for mode in ("P", "L", "LA"):
            with self.subTest(mode=mode):
                image = Image.new(mode, (100, 100))
                prepared = prepare_image(encode(image, "PNG"), "image/png")
                self.assertEqual(prepared.image.mode, "RGBA")

    def test_declared_mime_parameters_and_case_are_ignored(self):
        prepared = prepare_image(png(), "Image/PNG; charset=binary")
        self.assertEqual(prepared.mime_type, "image/png")

    def test_missing_declared_mime_falls_back_to_the_bytes(self):
        self.assertEqual(prepare_image(png(), None).mime_type, "image/png")

    def test_oversized_resolution_is_scaled_down_keeping_aspect(self):
        prepared = prepare_image(png(4000, 1000), "image/png")
        self.assertTrue(prepared.resized)
        self.assertEqual(prepared.image.size, (MAX_WORKING_SIDE_PX, MAX_WORKING_SIDE_PX // 4))
        self.assertEqual(prepared.original_size, (4000, 1000))

    def test_exif_orientation_is_applied(self):
        exif = Image.Exif()
        exif[274] = 6  # "rotate 90° clockwise to display"
        data = encode(Image.new("RGB", (300, 120), (0, 0, 0)), "JPEG", exif=exif.tobytes())
        prepared = prepare_image(data, "image/jpeg")
        self.assertTrue(prepared.transposed)
        self.assertEqual(prepared.image.size, (120, 300))

    def test_metadata_describes_shape_only(self):
        metadata = prepare_image(png(), "image/png").as_metadata()
        self.assertEqual(metadata["widthPx"], 320)
        self.assertEqual(metadata["mimeType"], "image/png")
        self.assertNotIn("data", metadata)


class RejectedImageTests(unittest.TestCase):
    def assert_rejected(self, code: str, data: bytes, declared="image/png", **kwargs):
        with self.assertRaises(RejectedInput) as caught:
            prepare_image(data, declared, **kwargs)
        self.assertEqual(caught.exception.code, code)
        # Input faults are content faults: never retryable.
        self.assertIsInstance(caught.exception, ContentError)
        self.assertFalse(caught.exception.retryable)
        return caught.exception

    def test_empty_file(self):
        self.assert_rejected("INPUT_IMAGE_CORRUPT", b"")

    def test_unsupported_formats(self):
        for fmt in ("GIF", "BMP", "TIFF"):
            with self.subTest(fmt=fmt):
                data = encode(Image.new("RGB", (100, 100)), fmt)
                self.assert_rejected("INPUT_UNSUPPORTED_FORMAT", data, declared=None)
        self.assert_rejected("INPUT_UNSUPPORTED_FORMAT", b"<html>not an image</html>", declared=None)

    def test_declared_type_outside_the_allow_list(self):
        self.assert_rejected("INPUT_UNSUPPORTED_FORMAT", png(), declared="image/gif")

    def test_declared_type_that_disagrees_with_the_bytes(self):
        jpeg = encode(Image.new("RGB", (100, 100)), "JPEG")
        self.assert_rejected("INPUT_MIME_MISMATCH", jpeg, declared="image/png")

    def test_file_over_the_byte_limit(self):
        data = png()
        self.assert_rejected("INPUT_TOO_LARGE", data, max_bytes=len(data) - 1)

    def test_resolution_too_small(self):
        self.assert_rejected("INPUT_RESOLUTION_TOO_SMALL", png(32, 400))

    def test_resolution_too_large_is_refused_before_decoding(self):
        # Header claims 20000x20000 and there are no pixels at all: if the size
        # check ran after the decode, this would surface as "corrupt" instead.
        self.assert_rejected("INPUT_RESOLUTION_TOO_LARGE", png_header_only(20000, 20000))
        # Under Pillow's own bomb limit, so only our pixel cap stops it.
        self.assert_rejected("INPUT_RESOLUTION_TOO_LARGE", png_header_only(5000, 5000))

    def test_truncated_pixel_data(self):
        data = encode(Image.effect_noise((256, 256), 64).convert("RGB"), "PNG")
        self.assert_rejected("INPUT_IMAGE_CORRUPT", data[: len(data) // 2])

    def test_truncated_jpeg(self):
        data = encode(Image.effect_noise((256, 256), 64).convert("RGB"), "JPEG")
        self.assert_rejected("INPUT_IMAGE_CORRUPT", data[: len(data) // 3], declared="image/jpeg")

    def test_garbage_after_a_valid_signature(self):
        self.assert_rejected("INPUT_IMAGE_CORRUPT", b"\x89PNG\r\n\x1a\n" + b"\x00" * 64)


class SniffTests(unittest.TestCase):
    def test_magic_numbers(self):
        self.assertEqual(sniff_mime(png()), "image/png")
        self.assertEqual(sniff_mime(b"\xff\xd8\xff\xe0"), "image/jpeg")
        self.assertEqual(sniff_mime(b"RIFF\x00\x00\x00\x00WEBPVP8 "), "image/webp")
        self.assertIsNone(sniff_mime(b"GIF89a"))


if __name__ == "__main__":
    unittest.main()
