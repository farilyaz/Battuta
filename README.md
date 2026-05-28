# Battuta

Battuta is a local CLI lead research ecosystem for Nap. It finds Indian companies with likely tech teams, enriches them from public web data, and drafts short personalized outreach emails for manual sending.

Battuta is intentionally not an email sender. It stores CSV files locally so every prospect, source, contact, and draft can be reviewed by a human.

## Install

```bash
npm install
npm run build
```

For local development:

```bash
npm run dev -- --help
```

To use AI enrichment and drafting, copy `.env.example` to `.env` and set:

```bash
OPENAI_API_KEY=...
OPENAI_BASE_URL=https://api.openai.com/v1
OPENAI_MODEL=gpt-4.1-mini
```

Any OpenAI-compatible `/chat/completions` endpoint can be used.

## Commands

Find 10 new Indian prospects and append them to `data/prospects.csv`:

```bash
npm run dev -- prospects --count 10
```

Discovery uses live public search where available and then fills gaps from a built-in India seed list. Existing CSV rows are preserved, and duplicate domains/company names are skipped so repeated runs keep adding new companies.

Research prospects and append findings to `data/research.csv`:

```bash
npm run dev -- enrich --limit 10
```

Draft a manual outreach email for a company:

```bash
npm run dev -- draft --company example.com
```

Inspect without writing:

```bash
npm run dev -- prospects --count 10 --dry-run
npm run dev -- enrich --limit 3 --dry-run
```

## Data Boundary

Battuta uses public web pages only. It may collect public company emails, public business phone numbers, contact forms, public founder/team profile URLs, and emails published on public personal or company sites. It does not bypass login walls, guess private emails, automate email sending, or evade access controls.

## CSV Files

- `data/prospects.csv`: company list, dedupe keys, source evidence, and score.
- `data/research.csv`: business summary, inferred pain points, evidence URLs, public contacts, and team/profile signals.
- `data/drafts.csv`: subject/body drafts for manual outreach.

The CSV files are ignored by git by default.
