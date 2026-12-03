# CI performance audit

Audit date: 2026-12-03. Repository: `Ronak-IIITD/acadria_AI`.
Source baseline: `main` at `f56576f6`.

**Status: audit complete; optimization blocked, not implemented.** There is no
GitHub Actions application CI workflow to optimize. The repository is personally
owned, so both the required GitHub merge queue and Blacksmith runners need an
ownership change first. No speed target,
cache-hit target, merge safety guarantee, or cost saving has been established.

## Available history

Requested the last 150 workflow runs; GitHub returned only **2**. Both are dynamic
**Copilot code review**, not test, build, lint, or typecheck workflows:

- [Run 23528388087](https://github.com/Ronak-IIITD/acadria_AI/actions/runs/23528388087):
  created `2026-03-25T06:40:19Z`.
- [Run 23529028063](https://github.com/Ronak-IIITD/acadria_AI/actions/runs/23529028063):
  created `2026-03-25T07:02:04Z`.

Both succeeded. These eight jobs are the entire available job sample:

| Run | Job ID | Job | Waiting proxy (s) | Setup (s) | Running (s) | Setup + running (s) |
| --- | --- | --- | ---: | --- | --- | ---: |
| 23528388087 | 68486652159 | Prepare | 3 | Unknown | Unknown | 3 |
| 23528388087 | 68486661562 | Agent | 3 | Unknown | Unknown | 179 |
| 23528388087 | 68486918778 | Upload results | 4 | Unknown | Unknown | 9 |
| 23528388087 | 68486935552 | Cleanup artifacts | 3 | Unknown | Unknown | 2 |
| 23529028063 | 68488544243 | Prepare | 3 | Unknown | Unknown | 3 |
| 23529028063 | 68488554592 | Agent | 3 | Unknown | Unknown | 257 |
| 23529028063 | 68488950355 | Upload results | 4 | Unknown | Unknown | 9 |
| 23529028063 | 68488970146 | Cleanup artifacts | 3 | Unknown | Unknown | 4 |
| **p50** | | | **3** | **Unknown** | **Unknown** | **4** |
| **p95** | | | **4** | **Unknown** | **Unknown** | **257** |

Method: waiting proxy = `started_at - created_at`; setup + running =
`completed_at - started_at` (including teardown). Percentiles use nearest rank: sorted sample at
`ceil(percentile * sample_count)`. Job creation can follow dependencies, so the
waiting proxy is not total PR waiting time. Every job has an empty `steps` array;
separating setup from execution would invent data. These jobs used
`ubuntu-latest` in the GitHub Actions runner group.

Review-run wall times, from run creation to the last job completion, were 210s
and 288s (498s total); summed on-runner job time was 466s. Do not use run
`updated_at` as completion time. This is a small review-only sample, **not an
application CI latency distribution**. The largest visible bucket is combined
setup/execution in the review Agent, not application tests.

## Repository state

- No checked-in `.github/workflows` directory or application CI runs.
- Public repository, `isInOrganization: false`.
- `main` protection and merge queue are both null in GraphQL; rulesets are empty.
  The branch-protection REST endpoint returns HTTP 404, "Branch not protected."
- No registered repository runners. This alone does not establish whether a
  runner-provider GitHub App is installed or an account has available credit.
- Existing local checks are Vitest, TypeScript, Vite build, and pytest; see
  [the core workflow](CORE_WORKFLOW.md#verification). These were not executed
  for this documentation-only change.
- npm lockfile exists; no configured ESLint or Prettier to remove. No tool
  switches, test selection, retries, timeout changes, or disabled tests were made.

## Reproduce the audit

Run with an authenticated GitHub CLI account with repository access:

```sh
repo=Ronak-IIITD/acadria_AI
gh repo view "$repo" --json nameWithOwner,visibility,defaultBranchRef
gh run list --repo "$repo" --limit 150 \
  --json databaseId,workflowName,status,conclusion,createdAt,event,headBranch
gh api "repos/$repo/actions/workflows?per_page=100"
for run in 23528388087 23529028063; do
  gh api "repos/$repo/actions/runs/$run/jobs?per_page=100"
done
gh api "repos/$repo/rulesets?includes_parents=true&per_page=100"
gh api "repos/$repo/branches/main/protection"
gh api "repos/$repo/actions/runners"
gh api graphql -f query='query {
  repository(owner:"Ronak-IIITD", name:"acadria_AI") {
    isInOrganization isPrivate
    defaultBranchRef { name branchProtectionRule { requiresStatusChecks } }
    mergeQueue { id }
  }
}'
git ls-tree -r --name-only f56576f6 .github
```

All listed retrievals succeeded except the expected branch-protection HTTP 404
(`gh` exit 1). The tree query returned no paths. These commands inspect state;
they do not configure protection, purchase runners, or create a queue.

## Account decisions and monthly cost

1. **Organization ownership:** GitHub documents merge queues for public
   organization-owned repositories, or private organization repositories on
   Enterprise Cloud. Choose an organization and authorize the transfer; a
   personal paid plan does not resolve the ownership requirement. A Free
   organization retaining this repository's public visibility need not add a
   GitHub subscription charge, according to published eligibility; enablement
   has not been tested. After choosing the destination, the owner can transfer
   via repository **Settings → General → Danger Zone → Transfer ownership**.
   Do not transfer or change visibility implicitly.
2. **Blacksmith account and GitHub App access:** Blacksmith's quickstart explicitly
   excludes personal repositories. Approve installation for the chosen
   organization/repository through `app.blacksmith.sh` and a spending limit
   before running paid jobs.
   Published standard Linux x64 8-vCPU pricing is **$0.016 per runner-minute**.
   The documented monthly allowance is 3,000 x64 2-vCPU-equivalent minutes per
   organization: at most **750 8-vCPU minutes** if otherwise unused.
   Example only: 2,000 billable 8-vCPU minutes/month would cost approximately
   **$20/month** after that allowance, or **$32** if it is already consumed.
   Actual monthly workload, billing granularity, eligibility, and shared credit
   are unverified; this is not a measured forecast. Confirm payment setup during
   onboarding: public pricing advertises no credit card required, while the
   [terms](https://docs.blacksmith.sh/about/terms-of-service) require a payment
   method.
3. **Secrets:** no production Clerk, Convex, or AI-provider secrets are requested
   for the initial mocked application checks. Provider authorization belongs in
   its account installation flow, not in committed files or chat.

Sources: [GitHub merge-queue availability](https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/incorporating-changes-from-a-pull-request/merging-a-pull-request-with-a-merge-queue),
[queue configuration and required `merge_group` trigger](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/managing-a-merge-queue),
[Blacksmith account prerequisites](https://docs.blacksmith.sh/introduction/quickstart),
[runner allowance](https://docs.blacksmith.sh/blacksmith-runners/overview),
and [standard runner prices](https://docs.blacksmith.sh/blacksmith-runners/flex-scheduling#pricing).

Once ownership and runner access are approved, establish an unselected full-suite
`merge_group` gate and enforce it on `main`, then measure the first real CI runs
before making separate, side-by-side-tested tool or selection changes. Merely
adding a workflow does not enforce a merge queue. The managed Copilot review
workflow is not a checked-in runner definition; its runner customization has not
been verified.

## Before and after this audit PR

| Metric | Before | After |
| --- | --- | --- |
| Application CI median / p95 | Unavailable: no runs | Unavailable: no workflow change |
| Enforced full-suite merge queue | Absent | Absent; ownership decision required |
| Application CI total runtime | Unavailable, not zero-duration validation | Unavailable |
| Actual monthly CI invoice | Not retrieved | Not retrieved |
| New Blacksmith spend authorized | None | $0; no paid runner jobs requested |

No performance improvement is claimed. The under-2-minute median and
under-3-minute p95 targets, separate setup budget, affected-selection negative
test, cache-hit rate, random-order isolation safety, and local hook budget remain
unverified. Do not treat a successful Copilot review as a passing application
suite, or merge this PR as proof that `main` is protected.
