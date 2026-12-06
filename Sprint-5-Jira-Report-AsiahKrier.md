# Sprint 5 Jira Report

**Jira project:** Ripple (RIPPLE): https://csci475project.atlassian.net/jira/software/projects/RIPPLE/boards/34

**Sprint:** MUSIC Sprint 5 (Sprint 5), November 17, 2026 – December 5, 2026

**Jira sprint dates:** started in Jira November 17, 2026; scheduled end December 5, 2026; still Active in Jira as of December 5, 2026

## Sprint Commitment vs Delivery

| Metric | Count |
|---|---|
| Issues committed at sprint start | 1 |
| Issues completed | 2 |
| Issues not completed | 0 |
| Issues added mid-sprint | 1 |

Committed at sprint start (added to the sprint when it was started on November 17): RIPPLE-15.
Added mid-sprint: RIPPLE-59 (December 3).

## Issue Breakdown by Type

| Type | To Do | In Progress | Done |
|---|---|---|---|
| Story | 0 | 0 | 1 |
| Task | 0 | 0 | 1 |
| Bug | 0 | 0 | 0 |

## Per-Student Work Allocation

| Student | Issues Assigned | Issues Completed |
|---|---|---|
| Asiah Krier | 1 | 1 |
| Israel Mora | 1 | 1 |

## Sprint Issues

| Key | Summary | Type | Assignee | Status |
|---|---|---|---|---|
| RIPPLE-59 | Improve the Microgenres tab with a dropdown, songs view and descriptions | Story | Asiah Krier | Done |
| RIPPLE-15 | New website look | Task | Israel Mora | Done |

## Estimation & Accuracy

| Metric | Value |
|---|---|
| Total story points committed | 0 (no story points were assigned in Jira) |
| Total story points completed | 0 (no story points were assigned in Jira) |
| Completion % | N/A by story points; 100% by issue count (2 of 2) |

## Workflow Discipline

- ☑ Issues moved through workflow states (To Do → In Progress → Done). 1 of 2 issues did; RIPPLE-15 went directly from To Do to Done when the blue theme was finished on November 30.
- ☑ Issues closed only after acceptance criteria met. RIPPLE-59 was moved to Done on December 3 after PR #51 passed tests and review.
- ☑ Sprint completed/closed in Jira

## Blockers & Scope Changes

- **Major blockers:**
  - Last.fm features stopped working: bios, similar artists, all-time top songs and microgenres all came back empty on the live site on December 1. Israel added logging for Last.fm requests (PR #50), which showed Last.fm returning error 33 ("Pro Required"): Last.fm now requires the owner of the API key to have a Last.fm Pro subscription. The site works when it uses Israel's key, which has Pro; Asiah's own key does not, so the new microgenre features could not be fully tested locally with it.
  - The first version of PR #51 had SonarQube findings. Israel fixed them in the same PR (commit `0bf75e4`) before merging.
  - For small microgenres, the Spotify genre-search fallback often returns no artists or songs, so those microgenres depend on Last.fm.
- **Scope changes:**
  - RIPPLE-59 (Microgenres dropdown, songs view and descriptions) was added mid-sprint on December 3 to track the Microgenres tab improvements.
  - RIPPLE-15 (New website look) was moved from the backlog into Sprint 5 when the sprint started and was completed as the blue theme (PR #49).
- **Spillover:** None. Both sprint issues were completed. RIPPLE-55 (Blend Ripple users' saved artists into recommendations) was not added to Sprint 5; it was marked Done in the backlog on December 4.

## Jira Evidence Links

- **Sprint report:** https://csci475project.atlassian.net/jira/software/projects/RIPPLE/boards/34/reports/sprint-retrospective?sprint=102
- **Backlog:** https://csci475project.atlassian.net/jira/software/projects/RIPPLE/boards/34/backlog
- **Board (Sprint 5 issues, filtered):** https://csci475project.atlassian.net/issues?jql=sprint%20%3D%20102%20ORDER%20BY%20key
