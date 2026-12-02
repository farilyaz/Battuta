# Battuta

Battuta is an open-source command-line search engine for finding and downloading public datasets for machine learning. It searches the Hugging Face Hub and saves the original data files locally.

## Install

Requires Node.js 22 or newer.

```sh
npm ci
npm run build
```

## Find and download a dataset

```sh
node dist/index.js search iris --license cc0-1.0
node dist/index.js inspect scikit-learn/iris
node dist/index.js download scikit-learn/iris Iris.csv -o data/downloads/iris.csv
```

Search returns dataset IDs, source URLs, reported licenses, and commit revisions. Inspect lists files with common tabular, text, image, and audio extensions. Pass `--revision <sha>` to inspect or download the version returned by search. The download prints a JSON record containing the source URL, commit, license, byte count, and SHA-256 hash. The destination must be new. Files are saved in their original format.

License metadata comes from the publisher. Check the dataset card and license terms for your intended training use.

## Refresh and cleanup

Run the same search again to replace its local catalog snapshot, dropping entries that are no longer returned. Snapshots are keyed by query, limit, and license filter. A failed refresh leaves the last successful snapshot available through `--cached`. Downloads are separate from search snapshots and can be removed independently.

The CLI queries the [Hugging Face Hub API](https://huggingface.co/docs/hub/api) on demand. Search covers public, ungated results from that catalog, with up to 100 candidates per query. Downloads default to a 1 GiB cap, configurable with `--max-bytes`.
