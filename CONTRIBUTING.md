# Contributing

Thanks for helping. Small, focused pull requests are easiest to review.

1. Fork, then run `./setup.sh` (or `setup.ps1` on Windows). The demo must still render.
2. Make one change per pull request and say what you checked:
   - Slide template changes: attach a before/after of `posts/0001-example/slide-*.png`.
   - Comment bot changes: `node comment-bot/test.mjs` passes; add a check for new behaviour.
   - Instagram MCP changes: `python instagram-mcp/server.py --check 0001` still works without a token.
3. Never commit secrets, tokens, real account IDs or personal data. `.env` is gitignored; keep it that way.
4. Generated media (slides, PDFs, MP4s, the `site/` folder) is gitignored. Don't commit it.

Good first contributions: new slide layouts or visuals in `engine/template.html`, new reel props in `reels/kit/props.js`,
more platforms (LinkedIn documents, TikTok) as MCP tools, and docs for other hosts than Cloudflare.

By contributing you agree that your work is released under the MIT License.
