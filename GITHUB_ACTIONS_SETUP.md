# GitHub Actions setup

The workflow in `.github/workflows/daily-video.yml` runs the video pipeline on a GitHub-hosted Linux runner. GitHub schedules use UTC, so it is configured for `13:15` UTC, which is `16:15` in Turkey (UTC+3), renders at 720p with software graphics, and schedules the finished upload for 00:00 Turkey time. You can also start it from the Actions tab with **Run workflow**.

Add these as repository Actions secrets before enabling the workflow:

- `GEMINI_API_KEY`: a newly rotated Gemini API key.
- `VAAYA_API_KEY`: a newly rotated Vaaya API key.
- `YOUTUBE_CLIENT_JSON`: the complete contents of `template/youtube-client.json`.
- `YOUTUBE_TOKEN_JSON`: the complete contents of `template/.youtube-token.json`.

Add secrets in **Settings → Secrets and variables → Actions → New repository secret**. The GitHub repository supplied for this setup is public, so all tracked source files and assets are visible. The API keys and OAuth files were excluded from Git; keep credentials only in Actions secrets. The local `.env`, OAuth files, narration reference, temporary renders, and old finished videos are excluded from Git.

After each run, the workflow commits only `template/out/story-history.json` so later stories can avoid repeating earlier plots. It also keeps the rendered MP4 as an Actions artifact for three days.

GitHub schedule events can start late or be skipped during service load. Private repositories use the plan's included Actions minutes; public repositories have free standard runner usage. The render has no GPU and may take a long time, so the first scheduled run should be checked in the Actions page.
