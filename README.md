# Battuta

Battuta is an open-source command-line search engine for getting usable machine learning datasets. It finds and downloads existing public datasets, and builds new text, voice, audio, and image datasets when the one you need does not exist.

## Install

Requires Node.js 22.1 or newer. Voice and audio builds also need [ffmpeg](https://ffmpeg.org).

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

## Build a dataset

```sh
# Text chunks from Wikipedia
node dist/index.js build beekeeping -n 500 -o data/built/bees

# Voice clips with transcripts and speakers (Lingua Libre; "*" means any word)
node dist/index.js build "*" --type voice --lang hin -n 200 --per-group 20 -o data/built/hindi

# Other audio, or images with descriptions (Wikimedia Commons)
node dist/index.js build birdsong --type audio --clip-seconds 10 -n 50 -o data/built/birds
node dist/index.js build lighthouse --type image -n 100 -o data/built/lighthouses

# Scrape exactly the fields you want
node dist/index.js build quotes --from https://quotes.toscrape.com/ --item .quote \
  --select quote=.text --select author=.author --follow ".next a" -n 100 -o data/built/quotes

# Reuse rows, audio, or images from an existing dataset
node dist/index.js build iris --from hf:scikit-learn/iris -n 150 -o data/built/iris
```

Each build is a new directory that loads directly with `load_dataset("data/built/bees")` (audio also needs `pip install torchcodec`):

- `data/`: train, validation, and test splits as JSONL, with media files beside their metadata.
- `README.md`: a dataset card with licenses and what was dropped.
- `manifest.json`: the options, counts, and licenses of the build.

Every row records its source, license, and attribution. Duplicates are removed. Splits never share a page, speaker, or original recording; use `--group-by speaker_id` to set this for a Hugging Face dataset. Audio becomes 16 kHz mono WAV. Run `build --help` for all options.

Catalog sources accept only public domain, attribution, and share-alike licenses by default; `--license permissive` excludes share-alike. Sources you name with a URL or `hf:` are kept with whatever license they declare, or `null`; pass `--license` to filter them too. Check that you may use scraped material.

The scraper obeys `robots.txt`, stays on one site, and reads public HTML without running JavaScript. It does not log in or bypass access controls.

Wikimedia throttles clients that do not identify themselves. For anything beyond a small build, set `BATTUTA_USER_AGENT` to a name and contact, as its [policy](https://foundation.wikimedia.org/wiki/Policy:Wikimedia_Foundation_User-Agent_Policy) asks. Press Ctrl-C to stop early and save what has been built.

## Refresh and cleanup

Run the same search again to replace its local catalog snapshot, dropping entries that are no longer returned. Snapshots are keyed by query, limit, and license filter. A failed refresh leaves the last successful snapshot available through `--cached`. Downloads are separate from search snapshots and can be removed independently.

The CLI queries the [Hugging Face Hub API](https://huggingface.co/docs/hub/api) on demand. Search covers public, ungated results from that catalog, with up to 100 candidates per query. Downloads default to a 1 GiB cap, configurable with `--max-bytes`.
