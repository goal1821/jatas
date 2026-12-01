import csv
from collections import defaultdict
import statistics
import os
from scripts.common import output_dir

cache = output_dir() / ".cache" / "matplotlib"
cache.mkdir(parents=True, exist_ok=True)
os.environ.setdefault("MPLCONFIGDIR", str(cache))
import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt


def main():
    root = output_dir()
    groups = defaultdict(list)
    with (root / "raw/query_timings.csv").open() as file:
        for row in csv.DictReader(file):
            groups[
                (
                    row["query_id"],
                    row["index_mode"],
                    int(row["scale"]),
                    row["candidate_id"],
                )
            ].append(float(row["elapsed_ms"]))
    figure_dir = root / "figures"
    figure_dir.mkdir(exist_ok=True)
    for query in sorted({key[0] for key in groups}):
        figure, axis = plt.subplots(figsize=(8, 4.5))
        for mode in ("baseline", "optimized"):
            by_scale = defaultdict(list)
            for (name, index_mode, scale, candidate), values in groups.items():
                if name == query and index_mode == mode:
                    by_scale[scale].append(statistics.median(values))
            scales = sorted(by_scale)
            axis.plot(
                scales,
                [max(by_scale[scale]) for scale in scales],
                marker="o",
                label=mode,
            )
        axis.set(
            xscale="log",
            xlabel="Application rows",
            ylabel="Median client round trip (ms)",
            title=f"{query} · higher median of measured candidates",
        )
        axis.grid(alpha=0.2)
        axis.legend()
        figure.tight_layout()
        figure.savefig(figure_dir / f"{query}.png", dpi=180)
        plt.close(figure)
    print(figure_dir)


if __name__ == "__main__":
    main()
