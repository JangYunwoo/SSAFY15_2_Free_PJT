"""Is the working photo good enough to measure a colour from?

Measured on CIELAB lightness at the fixed working size, so the thresholds
mean the same thing for every upload:

``dark``         the 95th-percentile lightness is below `DARK_P95_L`: almost
                 every pixel is near black, so hue is noise.
``overexposed``  the 5th-percentile lightness is above `BRIGHT_P5_L`: the
                 frame is blown out, colour is gone.
``blur``         edge energy — the mean of the `EDGE_SAMPLE` strongest
                 gradient magnitudes after a σ=1 Gaussian — is below
                 `BLUR_EDGE_ENERGY` L*/px. Taking the strongest edges (not
                 the Laplacian variance) keeps sensor noise from passing a
                 blurry photo: noise is weak everywhere, a real edge is
                 strong somewhere.

Darkness and exposure are checked first because a dark frame also has weak
edges and "too dark" is the advice that fixes it.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
from scipy import ndimage

from .errors import AnalysisFailure

DARK_P95_L = 25.0
BRIGHT_P5_L = 92.0
BLUR_EDGE_ENERGY = 5.0
EDGE_SAMPLE = 500
EDGE_SIGMA = 1.0


@dataclass(frozen=True)
class QualityReport:
    p5_lightness: float
    p50_lightness: float
    p95_lightness: float
    edge_energy: float

    def as_metadata(self) -> dict[str, float]:
        return {
            "lightnessP5": round(self.p5_lightness, 2),
            "lightnessP50": round(self.p50_lightness, 2),
            "lightnessP95": round(self.p95_lightness, 2),
            "edgeEnergy": round(self.edge_energy, 3),
        }

    @property
    def sharpness(self) -> float:
        """0..1 margin above the blur threshold, for the confidence score."""
        return float(np.clip((self.edge_energy - BLUR_EDGE_ENERGY) / 10.0, 0.0, 1.0))


def measure(lightness: np.ndarray, opaque: np.ndarray) -> QualityReport:
    """Statistics over opaque pixels (a transparent cut-out's empty area is not "dark")."""
    values = lightness[opaque]
    smoothed = ndimage.gaussian_filter(lightness, EDGE_SIGMA, mode="nearest")
    grad_y, grad_x = np.gradient(smoothed)
    magnitude = np.hypot(grad_x, grad_y)[opaque]
    count = min(EDGE_SAMPLE, magnitude.size)
    strongest = np.partition(magnitude, magnitude.size - count)[magnitude.size - count:]
    return QualityReport(
        p5_lightness=float(np.percentile(values, 5)),
        p50_lightness=float(np.percentile(values, 50)),
        p95_lightness=float(np.percentile(values, 95)),
        edge_energy=float(strongest.mean()),
    )


def check(report: QualityReport) -> None:
    """Raise `IMAGE_QUALITY_TOO_LOW` with the reason the player can act on."""
    if report.p95_lightness < DARK_P95_L:
        raise AnalysisFailure(
            "IMAGE_QUALITY_TOO_LOW", "dark", f"lightness p95 {report.p95_lightness:.1f} < {DARK_P95_L}"
        )
    if report.p5_lightness > BRIGHT_P5_L:
        raise AnalysisFailure(
            "IMAGE_QUALITY_TOO_LOW", "overexposed", f"lightness p5 {report.p5_lightness:.1f} > {BRIGHT_P5_L}"
        )
    if report.edge_energy < BLUR_EDGE_ENERGY:
        raise AnalysisFailure(
            "IMAGE_QUALITY_TOO_LOW", "blur", f"edge energy {report.edge_energy:.2f} < {BLUR_EDGE_ENERGY}"
        )
