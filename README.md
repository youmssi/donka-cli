![Donka CLI](.github/assets/banner.svg)

<h1 align="center">Donka CLI</h1>

<p align="center">
    Pull released decisions from Donka Studio into your CI/CD pipelines
</p>

<p align="center">
    <a href="https://github.com/youmssi/donka-cli/actions/workflows/validate.yml"><img src="https://img.shields.io/github/actions/workflow/status/youmssi/donka-cli/validate.yml?branch=develop&label=CI" alt="CI"/></a>
    <a href="https://github.com/youmssi/donka-cli/releases/latest"><img src="https://img.shields.io/github/v/release/youmssi/donka-cli?label=release" alt="Latest release"/></a>
    <a href="https://scorecard.dev/viewer/?uri=github.com/youmssi/donka-cli"><img src="https://api.securityscorecards.dev/projects/github.com/youmssi/donka-cli/badge" alt="OpenSSF Scorecard"/></a>
    <a href="LICENSE"><img src="https://img.shields.io/github/license/youmssi/donka-cli" alt="License"/></a>
    <img src="https://img.shields.io/badge/node-%E2%89%A522.12-339933?logo=node.js&logoColor=white" alt="Node 22.12 or later"/>
    <a href="docs/ci-templates.md"><img src="https://img.shields.io/badge/CI-GitHub%20%C2%B7%20GitLab%20%C2%B7%20Azure-1d4f91" alt="GitHub, GitLab and Azure templates"/></a>
    <a href="https://github.com/youmssi/donka"><img src="https://img.shields.io/badge/part%20of-Donka-1d4f91" alt="Part of Donka"/></a>
</p>

<p align="center">
    <a href="https://github.com/youmssi/donka-docs">Documentation</a> ·
    <a href="docs/pull.md">donka pull</a> ·
    <a href="docs/form.md">Forms</a> ·
    <a href="docs/ci-templates.md">CI templates</a> ·
    <a href="docs/mcp.md">MCP bridge</a> ·
    <a href="CONTRIBUTING.md">Contributing</a> ·
    <a href="SECURITY.md">Security</a>
</p>

## Introduction

The Donka CLI is a command-line tool for delivery pipelines. `donka pull` asks Studio which
release a target resolves to (the newest, a version, or what is live on an environment),
downloads its artifact, verifies its checksum and leaves it ready for the pipeline to publish
wherever a Runtime reads releases from. `donka form` pulls a decision's input contract, fails a
pipeline the day a form stops matching it, and starts a new form from it. `donka mcp start`
runs a local bridge for AI tools.

It is part of [Donka](https://github.com/youmssi/donka), the business rules management system:
it reads from [Donka Studio](https://github.com/youmssi/donka) with a read-only CI token and
never changes anything there.

## Features

- **Every target**: the newest release, a release by id or version, or what is live on
  `staging` or `production`
- **Checksum verified**: the download must match the SHA-256 Studio published
- **Scheduled-job friendly**: `--current` exits `3` when nothing changed, so you skip the upload
- **Sync semantics**: `--unpack` writes only what changed, atomically; `--delete` mirrors exactly
- **Forms kept in step**: `donka form check` lists every field a form is missing, renames,
  types differently or requires on one side only; `donka form init` starts a form from the contract
- **Ready-made CI**: a GitHub action and GitLab CI and Azure Pipelines templates, all tested
- **Safe with secrets**: the CI token travels in the environment and is never printed
- **No registry needed**: ships as a single package on each GitHub release, mirror-friendly

## How the CLI fits

The CLI runs in your pipeline, not in Donka. It moves releases from Studio to the storage a
[Donka Runtime](https://github.com/youmssi/donka-runtime) reads, and checks your forms against
the contracts those releases carry.

```mermaid
flowchart LR
    studio["Donka Studio"] -- "release artifact,<br/>input contract" --> cli
    subgraph cli["Donka CLI · this repository"]
        pull["donka pull"]
        form["donka form"]
        mcp["donka mcp"]
    end
    pipeline["Your CI/CD<br/>GitHub · GitLab · Azure"] -- "runs" --> cli
    pull -- "verified files" --> store[("Your release storage")]
    store --> runtime["Donka Runtime"]
    form -- "check" --> forms["Your forms<br/>Fieldkit or your own"]
    mcp -- "local MCP endpoint" --> ai["AI tools"]
    style cli fill:#e8eef7,stroke:#1d4f91,stroke-width:2px
```

## Stack

| Part         | Technology                                                      |
| ------------ | --------------------------------------------------------------- |
| Language     | TypeScript, Node.js 22.12 or later, ES modules                  |
| Commands     | citty                                                           |
| MCP bridge   | Model Context Protocol SDK, Hono, WebSocket (ws), zod           |
| Build        | rolldown, one bundled file per release                          |
| Distribution | a package on each GitHub release, no registry needed            |
| CI templates | a GitHub action, GitLab CI and Azure Pipelines templates        |
| Tests        | Node's test runner against a fake Studio, with coverage reports |

## Quick start

1. In Studio, open the project's **Settings → CI tokens** and create a token.
2. Run the CLI (Node.js 22.12 or later):

```bash
export DONKA_URL=https://donka.bank.example
export DONKA_TOKEN=dnk_ci_...                 # the CI token, read-only
# or DONKA_TOKEN_FILE=/run/secrets/donka_token: a file holding it (not both)

VERSION=0.5.0 # x-release-please-version
npx --yes --package "https://github.com/youmssi/donka-cli/releases/download/v$VERSION/donka-cli-$VERSION.tgz" \
  donka pull --project credit-pme --target env:production --out ./dist

aws s3 cp ./dist/ s3://my-bucket/rules/live/ --recursive
```

| Target                      | Resolves to                         |
| --------------------------- | ----------------------------------- |
| `main` (default)            | the project's newest release        |
| `commit:<release id>`       | that release, by its id             |
| `release:<version>`         | that release, by version (`v1.4.0`) |
| `env:<staging\|production>` | what is live on that environment    |

| Exit code | Meaning                                       |
| --------- | --------------------------------------------- |
| `0`       | Artifact downloaded                           |
| `1`       | Error                                         |
| `2`       | Usage error                                   |
| `3`       | Nothing to do: `--current` still matches      |
| `4`       | No release yet, or nothing live on the target |

Every option, naming rule and example is in [docs/pull.md](docs/pull.md).

## CI/CD

```yaml
# GitHub Actions
- uses: youmssi/donka-cli/actions/pull@v0.5.0 # x-release-please-version
  with:
    url: https://donka.bank.example
    token: ${{ secrets.DONKA_TOKEN }}
    project: credit-pme
    target: env:production
```

GitLab CI (`extends: .donka-pull`) and Azure Pipelines (a steps template) work the same way, and
each has a form check beside it (`actions/form-check`, `.donka-form-check`). Inputs, outputs and
examples: [docs/ci-templates.md](docs/ci-templates.md).

## Documentation

| Page                                                                               | What it covers                                                |
| ---------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| [docs/pull.md](docs/pull.md)                                                       | `donka pull`: targets, options, output naming, sync, examples |
| [docs/form.md](docs/form.md)                                                       | `donka form`: pull contracts, check a form, start one         |
| [docs/ci-templates.md](docs/ci-templates.md)                                       | GitHub action, GitLab CI and Azure Pipelines templates        |
| [docs/mcp.md](docs/mcp.md)                                                         | The MCP bridge for AI tools                                   |
| [rules-sync API](https://github.com/youmssi/donka/blob/develop/docs/rules-sync.md) | The Studio API the CLI speaks                                 |
| [DONKA.md](DONKA.md)                                                               | What this fork changes from upstream                          |
| [SECURITY.md](SECURITY.md)                                                         | How to report a vulnerability privately                       |

The product documentation, for the teams that integrate and run Donka (installation, the decision
API, CLI and CI/CD, operations, security answers), is built for each release from these pages in
[donka-docs](https://github.com/youmssi/donka-docs).

## Contributing

Read [AGENTS.md](AGENTS.md) and [CONTRIBUTING.md](CONTRIBUTING.md) first. Stories live in the
[Studio backlog](https://github.com/youmssi/donka/tree/develop/docs/backlog); each one gets a
`dnk-<n>-<slug>` branch, squash-merged into `develop`.

```bash
pnpm install
pnpm build        # bundle to dist/
pnpm test         # the CLI and the CI templates against a fake Studio
pnpm lint && pnpm typecheck && pnpm format
node scripts/check-links.mjs   # every relative link and heading of the Markdown pages
```

## License

MIT, see [LICENSE](LICENSE). Donka CLI is a fork of [gorules/cli](https://github.com/gorules/cli);
the original copyright notice is kept.
