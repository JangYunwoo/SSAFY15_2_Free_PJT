"""Representative body colour, secondary colour, finish and a simple pattern.

Everything is measured in CIELAB on the vehicle mask from `segment`.

Sampling
    The mask is eroded by `EDGE_ERODE_PX` (anti-aliased edges mix the car
    with the background) and, with the border colour model, pixels still
    within `FOREGROUND_DELTA_E` of a background colour (sky through a window)
    are dropped. A saliency mask skips that drop: on a white car against a
    white wall it would drop the paint itself.

Clustering — deterministic by construction, no RNG
    Lloyd's k-means with `K` centres and `ITERATIONS` fixed iterations. The
    initial centres are the most populated `INIT_BIN`-unit Lab histogram bins
    (ties → lowest bin key) that are at least `INIT_SEPARATION` apart, so the
    same pixels always start from the same centres. Ties in assignment go to
    the lowest centre index (`argmin`). Centres closer than `MERGE_DELTA_E`
    are merged afterwards so a lit/shaded body is one colour, not two.

Scoring — why the background, highlights and shadows do not win
    Each cluster scores ``share × penalty``. The penalty down-weights what is
    on a car but is not its paint: very low lightness (tyres, glass, deep
    shadow), specular highlights (very light *and* achromatic *and* smaller
    than `SPECULAR_MAX_SHARE` of the car — larger than that it is white
    paint), and other achromatic reflections. A white, silver or black car still wins because
    its paint is the largest cluster even after the penalty. The winner's
    colour is then refined to the per-channel median of the pixels within
    `REFINE_DELTA_E` of it — the flat paint, not the cluster's mean, which a
    neighbouring shade would drag.

Lit paint — why a red car is not reported maroon, a white one not grey
    One paint under real light is several clusters: the sunlit side, the
    shaded side (often the larger) and highlights. Players name a car by its
    lit colour.

    * Chromatic body (winner chroma ≥ `LIT_MIN_CHROMA`): the *family* is every
      non-specular sample within `SHADE_HUE_DEG` of the winner's hue with
      chroma ≥ `LIT_MIN_CHROMA`. Shade lowers lightness (and for most hues
      chroma), a highlight removes chroma, so the body is the median of the
      family's top `LIT_CHROMA_QUANTILE` share by L* + C* — bright *and*
      saturated, the diffuse sunlit paint (chroma alone picks a yellow car's
      olive shade).
    * Light achromatic body (winner L ≥ `LIT_ACHROMATIC_MIN_L`, a white or
      silver car): the lightest achromatic cluster holding at least
      `LIT_MIN_FAMILY_SHARE` of the achromatic family, then the usual refine.
    * Dark achromatic (black) keeps the plain winner: its "light" clusters
      are reflections.

Secondary colour
    The best-scoring other cluster at least `SECONDARY_MIN_DELTA_E` from the
    body (dark trims count; highlights and the body's own shades — same hue
    within `SHADE_HUE_DEG`, darker *or lighter* — do not); a detected stripe
    overrides it. With no candidate, white on a dark body and near-black on a light one.

Finish (heuristic, recorded as such)
    ``metallic`` when specular pixels cover ≥ `METALLIC_SPECULAR` of the car
    *and* the paint's lightness IQR is ≥ `METALLIC_SPREAD_L` (a metallic
    flake gradient); ``glossy`` when specular share ≥ `GLOSSY_SPECULAR`;
    else ``matte``.

Pattern
    One horizontal stripe (`find_stripe`): a band of rows on the lower body
    where a non-body, non-highlight colour covers most of the car's width,
    with paint directly above and below it.
"""

from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np
from scipy import ndimage

from .segment import FOREGROUND_DELTA_E, Foreground

EDGE_ERODE_PX = 2
K = 6
ITERATIONS = 15
INIT_BIN = 8.0
INIT_SEPARATION = 12.0
MERGE_DELTA_E = 10.0
REFINE_DELTA_E = 14.0

DARK_L = 20.0
SHADOW_L = 30.0
SPECULAR_L = 90.0
SPECULAR_C = 10.0
ACHROMATIC_C = 8.0
SPECULAR_MAX_SHARE = 0.2
SHADE_HUE_DEG = 25.0

LIT_MIN_CHROMA = 15.0
LIT_MIN_FAMILY_SHARE = 0.25
LIT_CHROMA_QUANTILE = 0.25
LIT_ACHROMATIC_MIN_L = 50.0
LIT_FAMILY_MIN_PIXELS = 50

SECONDARY_MIN_DELTA_E = 20.0
GLOSSY_SPECULAR = 0.005
METALLIC_SPECULAR = 0.02
METALLIC_SPREAD_L = 8.0

STRIPE_MIN_DELTA_E = 25.0
STRIPE_MEMBER_DELTA_E = 16.0
STRIPE_ROW_SHARE = 0.6
STRIPE_MIN_HEIGHT = 0.04
STRIPE_MAX_HEIGHT = 0.25
STRIPE_MIN_EXTENT = 0.6
STRIPE_MIN_CENTER = 0.30
STRIPE_NEIGHBOUR_BODY = 0.5

MIN_SAMPLE_PIXELS = 200


class SampleTooSmall(ValueError):
    """Not enough clean vehicle pixels to measure a colour."""


@dataclass(frozen=True)
class Cluster:
    center: np.ndarray
    share: float
    score: float

    @property
    def lightness(self) -> float:
        return float(self.center[0])

    @property
    def chroma(self) -> float:
        return float(np.hypot(self.center[1], self.center[2]))


@dataclass(frozen=True)
class Stripe:
    """A horizontal stripe in vehicle-bbox-relative coordinates (0..1)."""

    lab: np.ndarray
    center_x: float
    center_y: float
    extent: float
    height: float

    def as_metadata(self) -> dict[str, float]:
        return {
            "centerX": round(self.center_x, 4),
            "centerY": round(self.center_y, 4),
            "extent": round(self.extent, 4),
            "height": round(self.height, 4),
        }


@dataclass(frozen=True)
class Style:
    body_lab: np.ndarray
    secondary_lab: np.ndarray
    secondary_source: str
    finish: str
    body_share: float
    separation: float
    specular_share: float
    lightness_spread: float
    stripe: Stripe | None
    clusters: list[Cluster] = field(default_factory=list)

    def as_metadata(self) -> dict[str, object]:
        return {
            "bodyLab": [round(float(v), 2) for v in self.body_lab],
            "secondaryLab": [round(float(v), 2) for v in self.secondary_lab],
            "secondarySource": self.secondary_source,
            "finish": self.finish,
            "finishMethod": "highlight-statistics-heuristic",
            "bodyShare": round(self.body_share, 4),
            "backgroundSeparation": round(self.separation, 2),
            "specularShare": round(self.specular_share, 4),
            "lightnessIqr": round(self.lightness_spread, 2),
            "clusters": [
                {"lab": [round(float(v), 1) for v in cluster.center], "share": round(cluster.share, 4),
                 "score": round(cluster.score, 4)}
                for cluster in self.clusters
            ],
            "pattern": "stripe" if self.stripe else "none",
            **({"stripe": self.stripe.as_metadata()} if self.stripe else {}),
        }


# --------------------------------------------------------------- k-means


def _initial_centers(samples: np.ndarray, k: int) -> np.ndarray:
    keys = np.floor(samples / INIT_BIN).astype(np.int64)
    bins, inverse, counts = np.unique(keys, axis=0, return_inverse=True, return_counts=True)
    inverse = np.asarray(inverse).reshape(-1)
    # Most populated first; ties by the bin key (np.unique already sorted it).
    order = sorted(range(len(bins)), key=lambda index: (-int(counts[index]), index))
    sums = np.zeros((len(bins), 3))
    np.add.at(sums, inverse, samples)
    means = sums / counts[:, None]
    chosen: list[np.ndarray] = []
    for index in order:
        candidate = means[index]
        if all(np.linalg.norm(candidate - other) >= INIT_SEPARATION for other in chosen):
            chosen.append(candidate)
        if len(chosen) == k:
            break
    return np.array(chosen)


def kmeans(samples: np.ndarray, k: int = K) -> tuple[np.ndarray, np.ndarray]:
    """Deterministic Lloyd's k-means; returns (centres, labels)."""
    centers = _initial_centers(samples, k)
    labels = np.zeros(len(samples), dtype=np.int64)
    for _ in range(ITERATIONS):
        distance = np.linalg.norm(samples[:, None, :] - centers[None, :, :], axis=2)
        labels = distance.argmin(axis=1)
        updated = centers.copy()
        for index in range(len(centers)):
            members = labels == index
            if members.any():
                updated[index] = samples[members].mean(axis=0)
        if np.array_equal(updated, centers):
            break
        centers = updated
    return centers, labels


def _merge(centers: np.ndarray, labels: np.ndarray, samples: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Union clusters whose centres are within `MERGE_DELTA_E`, largest absorbing smaller."""
    counts = np.bincount(labels, minlength=len(centers))
    order = sorted(range(len(centers)), key=lambda index: (-int(counts[index]), index))
    target = {index: index for index in range(len(centers))}
    roots: list[int] = []
    for index in order:
        if counts[index] == 0:
            continue
        for root in roots:
            if np.linalg.norm(centers[index] - centers[root]) < MERGE_DELTA_E:
                target[index] = root
                break
        else:
            roots.append(index)
    remap = np.array([roots.index(target[index]) if counts[index] else 0 for index in range(len(centers))])
    merged_labels = remap[labels]
    merged = np.array([samples[merged_labels == slot].mean(axis=0) for slot in range(len(roots))])
    return merged, merged_labels


# ---------------------------------------------------------------- scores


def _is_specular(lab: np.ndarray) -> np.ndarray:
    lab = np.asarray(lab)
    return (lab[..., 0] >= SPECULAR_L) & (np.hypot(lab[..., 1], lab[..., 2]) <= SPECULAR_C)


def body_penalty(center: np.ndarray, share: float) -> float:
    """How unlike paint a cluster is: 1 for paint, smaller for tyres/glass/highlights.

    A very light achromatic cluster is a specular highlight only while it is
    small; covering `SPECULAR_MAX_SHARE` or more of the car, it is white paint.
    """
    lightness = float(center[0])
    chroma = float(np.hypot(center[1], center[2]))
    penalty = 1.0
    if lightness < DARK_L:
        penalty *= 0.05
    elif lightness < SHADOW_L:
        penalty *= 0.5
    if lightness >= SPECULAR_L and chroma <= SPECULAR_C and share < SPECULAR_MAX_SHARE:
        penalty *= 0.1
    elif chroma < ACHROMATIC_C:
        penalty *= 0.6
    return penalty


def _refine(samples: np.ndarray, center: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    current = center
    members = np.ones(len(samples), dtype=bool)
    for _ in range(2):
        members = np.linalg.norm(samples - current, axis=1) <= REFINE_DELTA_E
        if not members.any():
            return current, members
        current = np.median(samples[members], axis=0)
    return current, members


# ----------------------------------------------------------------- style


def extract(lab: np.ndarray, foreground: Foreground) -> Style:
    """Measure the body/secondary colours, finish and stripe of the vehicle."""
    eroded = ndimage.binary_erosion(foreground.mask, structure=np.ones((3, 3), dtype=bool),
                                    iterations=EDGE_ERODE_PX)
    sample_mask = eroded if foreground.method == "saliency" else eroded & (foreground.background_distance > FOREGROUND_DELTA_E)
    samples = lab[sample_mask]
    if len(samples) < MIN_SAMPLE_PIXELS:
        raise SampleTooSmall(f"only {len(samples)} clean vehicle pixels")

    centers, labels = kmeans(samples)
    centers, labels = _merge(centers, labels, samples)
    shares = np.bincount(labels, minlength=len(centers)) / len(samples)
    clusters = [
        Cluster(center=centers[index], share=float(shares[index]),
                score=float(shares[index] * body_penalty(centers[index], float(shares[index]))))
        for index in range(len(centers))
    ]
    clusters.sort(key=lambda cluster: (-cluster.score, -cluster.share, tuple(cluster.center)))
    body_lab, members = _body_paint(samples, clusters)
    body_share = float(members.mean())
    separation = float(np.median(foreground.background_distance[sample_mask][members])) if members.any() else 0.0
    member_l = samples[members][:, 0] if members.any() else samples[:, 0]
    spread = float(np.percentile(member_l, 75) - np.percentile(member_l, 25))
    specular_share = float(_is_specular(samples).mean())

    if specular_share >= METALLIC_SPECULAR and spread >= METALLIC_SPREAD_L:
        finish = "metallic"
    elif specular_share >= GLOSSY_SPECULAR:
        finish = "glossy"
    else:
        finish = "matte"

    stripe = find_stripe(lab, foreground, body_lab, clusters)
    if stripe is not None:
        secondary, source = stripe.lab, "stripe"
    else:
        secondary, source = _secondary(body_lab, clusters)

    return Style(
        body_lab=np.asarray(body_lab, dtype=np.float64),
        secondary_lab=np.asarray(secondary, dtype=np.float64),
        secondary_source=source,
        finish=finish,
        body_share=body_share,
        separation=separation,
        specular_share=specular_share,
        lightness_spread=spread,
        stripe=stripe,
        clusters=clusters,
    )


def _body_paint(samples: np.ndarray, clusters: list[Cluster]) -> tuple[np.ndarray, np.ndarray]:
    """Lit body colour and the samples counted as body paint (see module docstring)."""
    winner = clusters[0]
    if winner.chroma >= LIT_MIN_CHROMA:
        chroma = np.hypot(samples[:, 1], samples[:, 2])
        hue = np.degrees(np.arctan2(samples[:, 2], samples[:, 1])) % 360.0
        difference = np.abs(hue - _hue(winner.center)) % 360.0
        family = (np.minimum(difference, 360.0 - difference) < SHADE_HUE_DEG) & (chroma >= LIT_MIN_CHROMA) & ~_is_specular(samples)
        if int(family.sum()) >= LIT_FAMILY_MIN_PIXELS:
            vivid = samples[:, 0] + chroma
            cut = np.quantile(vivid[family], 1.0 - LIT_CHROMA_QUANTILE)
            lit = family & (vivid >= cut)
            body = np.median(samples[lit], axis=0)
            # Paint share = the flat paint in sun or in shade (near the lit colour or the
            # winning cluster), not the whole hue family — a mosaic of random colours is
            # not one paint and must stay low-confidence
            _, shade = _refine(samples, winner.center)
            return body, shade | (np.linalg.norm(samples - body, axis=1) <= REFINE_DELTA_E)
        return _refine(samples, winner.center)
    if winner.lightness >= LIT_ACHROMATIC_MIN_L:
        family = [cluster for cluster in clusters if cluster.chroma < ACHROMATIC_C and cluster.lightness >= LIT_ACHROMATIC_MIN_L - 10.0]
        total = sum(cluster.share for cluster in family)
        lit = [cluster for cluster in family if cluster.share >= LIT_MIN_FAMILY_SHARE * total]
        if lit:
            # Lightest first; ties by share then the centre (deterministic)
            chosen = max(lit, key=lambda cluster: (cluster.lightness, cluster.share, tuple(-cluster.center)))
            return _refine(samples, chosen.center)
    return _refine(samples, winner.center)


def _secondary(body_lab: np.ndarray, clusters: list[Cluster]) -> tuple[np.ndarray, str]:
    best: tuple[float, Cluster] | None = None
    for cluster in clusters[1:]:
        if np.linalg.norm(cluster.center - body_lab) < SECONDARY_MIN_DELTA_E:
            continue
        if cluster.lightness >= SPECULAR_L and cluster.chroma <= SPECULAR_C:
            continue
        if _is_shade_of(cluster.center, body_lab):
            continue
        score = cluster.share
        if best is None or score > best[0]:
            best = (score, cluster)
    if best is not None:
        return best[1].center, "cluster"
    # Contrast default: white on a dark body, near-black on a light one.
    if float(body_lab[0]) < 60.0:
        return np.array([100.0, 0.0, 0.0]), "contrast-default"
    return np.array([13.0, 0.0, 0.0]), "contrast-default"


def _hue(lab: np.ndarray) -> float:
    return float(np.degrees(np.arctan2(lab[2], lab[1])) % 360.0)


def _same_hue(lab: np.ndarray, other: np.ndarray) -> bool:
    difference = abs(_hue(lab) - _hue(other)) % 360.0
    return min(difference, 360.0 - difference) < SHADE_HUE_DEG


def _is_shade_of(lab: np.ndarray, body_lab: np.ndarray) -> bool:
    """The body paint in shadow or in sun: same hue, darker or lighter — not a second colour."""
    body_chroma = float(np.hypot(body_lab[1], body_lab[2]))
    chroma = float(np.hypot(lab[1], lab[2]))
    if body_chroma < LIT_MIN_CHROMA or chroma < ACHROMATIC_C:
        return False
    return _same_hue(lab, body_lab)


def find_stripe(lab: np.ndarray, foreground: Foreground, body_lab: np.ndarray,
                clusters: list[Cluster]) -> Stripe | None:
    """The widest-area horizontal stripe on the lower body, or ``None``."""
    row0, row1, col0, col1 = foreground.bbox
    mask = foreground.mask[row0:row1, col0:col1]
    window = lab[row0:row1, col0:col1]
    height, width = mask.shape
    if height < 8 or width < 8:
        return None
    row_count = mask.sum(axis=1).astype(np.float64)
    body_rows = ((np.linalg.norm(window - body_lab, axis=2) <= REFINE_DELTA_E) & mask).sum(axis=1)
    body_frac = np.divide(body_rows, row_count, out=np.zeros(height), where=row_count > 0)

    best: tuple[float, Stripe] | None = None
    for cluster in clusters:
        if np.linalg.norm(cluster.center - body_lab) < STRIPE_MIN_DELTA_E:
            continue
        if cluster.lightness >= SPECULAR_L - 2 and cluster.chroma <= SPECULAR_C + 2:
            continue  # a highlight band is light, not paint
        member = (np.linalg.norm(window - cluster.center, axis=2) <= STRIPE_MEMBER_DELTA_E) & mask
        frac = np.divide(member.sum(axis=1), row_count, out=np.zeros(height), where=row_count > 0)
        for start, stop in _runs(frac >= STRIPE_ROW_SHARE):
            band = stop - start
            if not STRIPE_MIN_HEIGHT * height <= band <= STRIPE_MAX_HEIGHT * height:
                continue
            center_y = (start + stop) / 2 / height
            if center_y < STRIPE_MIN_CENTER:
                continue  # the greenhouse (windows) lives up there
            columns = np.flatnonzero(member[start:stop].mean(axis=0) >= 0.5)
            if columns.size == 0:
                continue
            extent = (columns[-1] + 1 - columns[0]) / width
            if extent < STRIPE_MIN_EXTENT:
                continue
            reach = max(2, band // 2)
            above = body_frac[max(0, start - reach):start]
            below = body_frac[stop:stop + reach]
            if above.size == 0 or below.size == 0:
                continue
            if above.mean() < STRIPE_NEIGHBOUR_BODY or below.mean() < STRIPE_NEIGHBOUR_BODY:
                continue
            stripe_lab = np.median(window[start:stop][member[start:stop]], axis=0)
            stripe = Stripe(
                lab=stripe_lab,
                center_x=float((columns[0] + columns[-1] + 1) / 2 / width),
                center_y=float(center_y),
                extent=float(extent),
                height=float(band / height),
            )
            area = extent * band
            if best is None or area > best[0]:
                best = (area, stripe)
    return best[1] if best else None


def _runs(flags: np.ndarray) -> list[tuple[int, int]]:
    """Half-open ``[start, stop)`` runs of True."""
    runs: list[tuple[int, int]] = []
    start = None
    for index, flag in enumerate(flags.tolist()):
        if flag and start is None:
            start = index
        elif not flag and start is not None:
            runs.append((start, index))
            start = None
    if start is not None:
        runs.append((start, len(flags)))
    return runs
