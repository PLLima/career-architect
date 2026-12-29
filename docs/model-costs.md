# Model Costs

What the app cost with a cloud model, as measured by the owner on real runs. Prices of Google change, so take these numbers as a guide.

## `gemini-helium`, the default since December 20, 2026

| Work | Cost | Measured |
| :--- | :---: | :--- |
| Targeted resume | about €0.16 | December 22, 2026 |
| Targeted resume and cover letter | €0.23 to €0.29 | December 22 and 23, 2026 |
| Networking handout, from the page of a link | about €0.10 | December 28, 2026 |
| Generalist Online Resume in three languages | about €0.12 (€0.04 each) | December 22, 2026 |
| Master CV in three languages | €0, without a model | |
| Career Intake, drafts from 3 prompts | about €0.10 | December 21, 2026 |
| Career Intake with links | about €0.03 | December 28, 2026 |
| LinkedIn headline and About in three languages | about €0.05 | December 23, 2026 |

The documents are of very similar quality to those of the model before.

### What makes a run cheaper or dearer

- **A resume and its letter:** the proofreading of the letter costs about €0.02. Since `ba04479`, that call also reads the stored projects and jobs, which is 3,000 to 4,000 more tokens. Its cost was not measured yet.
- **No paid repair for a few lines too many** since `66b1c0e`. Before that, the pair cost €0.25 to €0.28, and once about €0.40, when the letter also needed two repairs whose causes are gone (`9cd480f`, `6f93907`).
- **One choice of entries for all languages:** the generalist resume cost about €0.22 when each language chose its own, then €0.15, and €0.12 to €0.14 since.
- **A second document about a company** costs no search for 90 days.
- **Keeping the entries** of the last resume needs no plan at all while the summary is still true.

## `gemini-4-hydrogen`, until December 20, 2026

| Work | Cost |
| :--- | :---: |
| Master CV in three languages | about €1.00 (€0.33 each) |
| Generalist Online Resume in three languages | about €0.36 (€0.12 each) |
| Resume and cover letter for a posting | about €0.20 (€0.10 each) |

These were measured before `v1.1.0`, which made the prompts 77% to 87% shorter, took 380 to 590 tokens of LaTeX out of each answer, and lowered the thinking where it does not help.

## Local Mode

Local Mode costs nothing but time. On a laptop without a graphics card (Ryzen 7 5700U, 14 GB of usable memory), one document takes about 7 minutes, and a resume with its letter 15 to 20 minutes.

Measured on December 14, 2026, with `qwen3.5:4b` (3.3 GB) and `qwen2.5-coder:7b` (4.7 GB). It is meant for the time without a cloud account, not for daily use. [Architecture](architecture.md#local-models-on-a-small-computer) says how it was made to work at all.
