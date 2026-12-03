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

## Describe what you want

Connect your own AI once, then ask in plain language:

```sh
node dist/index.js ai setup ollama --model llama3.2          # local and free
node dist/index.js ai setup openai --model <model>           # reads OPENAI_API_KEY
node dist/index.js ai setup anthropic                        # reads ANTHROPIC_API_KEY
node dist/index.js ai setup custom --base-url https://host/v1 --model <model> --key-env MY_KEY
node dist/index.js ai test

node dist/index.js make "2000 arXiv abstracts about robotics labeled by whether they include real-world experiments"
```

Presets: openai, anthropic, gemini, openrouter, groq, mistral, deepseek, ollama, lmstudio. Any other OpenAI-compatible server works through `custom`. Keys are read from the environment or a local `.env` file and are never saved. With a hosted provider, the items to label are sent to that provider.

Your AI picks sources, search words, classes, labels, and a relevance filter. You see the plan and approve it before anything is built. Use `--plan` to only see it, or `--yes` to skip the question. A plan can use only the sources below, plus URLs and datasets that you wrote in the request.

## Build it yourself

```sh
# Label text with your AI, and keep only what is relevant
node dist/index.js build "bread" --from stackexchange@cooking -n 200 \
  --label "topic=equipment|technique|ingredient" --label "summary=one sentence summary" \
  --keep "is about baking bread at home" -o data/built/bread

# A balanced image classification dataset, one search per class
node dist/index.js build pets -t image --classes "cat,dog,rabbit" -n 300 -o data/built/pets

# Species photos, code, books, and transcribed voice
node dist/index.js build bugs -t image --from inaturalist --classes "Danaus plexippus,Apis mellifera" -n 200 -o data/built/bugs
node dist/index.js build "json parser" -t code --from github@python -n 200 --per-group 10 -o data/built/code
node dist/index.js build "sherlock" --from gutenberg -n 500 -o data/built/books
node dist/index.js build "*" -t voice --lang hin -n 200 --per-group 20 -o data/built/hindi

# Combine sources, each with its own search words
node dist/index.js build whales -t image --from openverse --from "nasa:ocean" --from met -n 100 -o data/built/whales

# Scrape exactly the fields you want
node dist/index.js build quotes --from https://quotes.toscrape.com/ --item .quote \
  --select quote=.text --select author=.author --follow ".next a" -n 100 -o data/built/quotes

# Reuse rows, audio, or images from an existing dataset
node dist/index.js build iris --from hf:scikit-learn/iris -n 150 -o data/built/iris
```

`--label` and `--keep` use your AI and work with every type. Images are sent to the model, so use one that can see; audio and voice are judged by their text only. Answers outside your allowed values are retried once and then dropped. Very long items are labeled from their first 8,000 characters. AI labels are not checked by a person, and the dataset card says so.

## Sources

| Source | Data | Labels included | License |
|---|---|---|---|
| `wikipedia` `wikisource` `wikibooks` `wikivoyage` `wikiquote` | Text | Title | CC BY-SA |
| `gutenberg` | Books | Author, subjects | Public domain (USA) |
| `arxiv` | Abstracts | Subject category | CC0 metadata |
| `stackexchange@site` | Questions and answers | Tags, scores | CC BY-SA |
| `github@language` | Code | Language, topics | Per repository |
| `openverse` | Images, audio | Tags | Creative Commons |
| `commons` | Images, audio | Description | Per file |
| `inaturalist` | Images, audio | Species | Creative Commons |
| `nasa` | Images | Caption, keywords | Public domain |
| `met` `cleveland` | Art images | Type, medium, culture | CC0 |
| `librivox` | Audiobooks | Title, author | Public domain |
| `lingualibre@language` | Voice | Transcript, speaker | Creative Commons |
| `pixabay` | Images | Tags | Pixabay license |
| `hf:<dataset>` | Any | All columns | Per dataset |
| A URL | Scraped text | Fields you select | Per page |

Run `battuta sources` for variants and keys. Only Pixabay needs a key (`PIXABAY_API_KEY`); `GITHUB_TOKEN` is optional and raises GitHub's limit from 60 requests an hour. Pixabay's terms have not been confirmed for ML datasets, so it is used only when you name it. Pexels and Unsplash are left out because their terms restrict machine learning use.

## What you get

Each build is a new directory that loads with `load_dataset("data/built/bread")` (audio also needs `pip install torchcodec`):

- `data/`: train, validation, and test splits as JSONL, with media files beside their metadata.
- `README.md`: a dataset card with label counts, licenses, and what was dropped.
- `manifest.json`: the options, counts, licenses, and AI model of the build.

Every row records its source, license, and attribution. Duplicates are removed. Splits never share a page, speaker, repository, observer, or recording; use `--group-by speaker_id` to set this for a Hugging Face dataset. Audio becomes 16 kHz mono WAV. Code files that look generated or contain recognizable credentials are skipped.

Public domain, attribution, and share-alike licenses are accepted by default; `--license permissive` excludes share-alike. URLs, `hf:` datasets, and Pixabay are kept with whatever license they declare; pass `--license` to filter them too. Check that you may use scraped material.

## Limits

The scraper obeys `robots.txt`, stays on one site, and reads public HTML without running JavaScript. It does not log in or bypass access controls.

When a site asks for a pause, Battuta waits up to a minute; for longer pauses it stops using that source and keeps what it has. Wikimedia throttles clients that do not identify themselves: for anything beyond a small build, set `BATTUTA_USER_AGENT` to a name and contact, as its [policy](https://foundation.wikimedia.org/wiki/Policy:Wikimedia_Foundation_User-Agent_Policy) asks. Press Ctrl-C to stop early and save what has been built.

Searches are cached in `data/catalog`. Run the same search again to refresh it, or pass `--cached` to read the last successful one. Downloads default to a 1 GiB cap, configurable with `--max-bytes`.
