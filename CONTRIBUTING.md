# Contributing

Start with [the guide](Docs/Getting-started.md) and [measurement design](Docs/Architecture.md). File a [problem](https://github.com/hummusonrails/first-blood/issues/new?template=problem.yml) with a minimal reproduction or propose an [idea](https://github.com/hummusonrails/first-blood/issues/new?template=idea.yml). Follow the [code of conduct](CODE_OF_CONDUCT.md).

## Before opening a pull request

1. Use a focused branch. Keep protocol examples synthetic and deterministic.
2. Put matcher behavior in `engine/` and shared replay and ticket logic in `shared/`. Keep signing in the wallet or CLI. Never include keys or authenticated provider URLs in a build. The wallet observer must remain unable to sign.
3. Run `pnpm format`, `pnpm check` and `pnpm test:ui`. See [testing](Docs/Testing.md) for browser prerequisites.
4. For UI changes, check phone and desktop widths, both themes and reduced motion. Include screenshots with sample data.
5. Explain any measurement change with the clock, input, denominator and comparison path. Include a regression test for protocol changes.

Keep keys, live captures, provider URLs and build outputs out of commits. Use [private reporting](SECURITY.md) for security risks. Contributions are made under the [MIT license](LICENSE).
