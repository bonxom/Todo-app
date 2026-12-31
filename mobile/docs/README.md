# Orbit Mobile Engineering Documentation

This directory holds architecture guides, roadmaps, design specs, implementation plans, and verification reviews for Orbit's native mobile clients (`mobile/android/`, and future `mobile/ios/`).

## Directory Layout

```text
mobile/docs/
├── README.md                                  # This index
├── roadmap.md                                 # Milestone roadmap (M0–M6 Android; future iOS)
├── android/
│   ├── architecture.md                        # Android module DAG, UDF, security, and testing rules
│   └── local-development.md                   # Added in M0: SDK setup, flavors, Gradle commands, emulator
└── superpowers/
    ├── specs/                                 # Milestone design specifications
    ├── plans/                                 # Ordered implementation plans
    └── reviews/                               # Milestone verification reviews & device evidence
```

## Guides

| Topic | Document |
| --- | --- |
| Overall mobile strategy & milestones (M0–M6) | [Mobile Roadmap](roadmap.md) |
| Android architecture, module DAG & invariants | [Android Architecture](android/architecture.md) |
| Android local setup, flavors & Gradle commands | [Android Local Development](android/local-development.md) |
| M0 Foundation & Auth design spec | [M0 Foundation & Auth Spec](superpowers/specs/2026-12-31-android-m0-foundation-auth-design.md) |
| M0 Foundation & Auth implementation plan | [M0 Foundation & Auth Plan](superpowers/plans/2026-12-31-android-m0-foundation-auth.md) |
| M0 Foundation & Auth verification review | [M0 Verification Review](superpowers/reviews/2026-12-31-android-m0-review.md) |
| M1 Core Workspace design (implemented on the feature branch) | [M1 Core Workspace Spec](superpowers/specs/2026-12-31-android-m1-core-workspace-design.md) |
| M1 Core Workspace implementation plan (implemented on the feature branch) | [M1 Core Workspace Plan](superpowers/plans/2026-12-31-android-m1-core-workspace.md) |
| M1 Core Workspace verification review | [M1 Verification Review](superpowers/reviews/2026-12-31-android-m1-review.md) |
| Backend API & domain invariants | [Backend Architecture](../../docs/architecture/backend.md) |
| Shared Orbit UI/UX design principles | [Orbit UI/UX Guide](../../docs/design/ui-ux.md) |
| Mandatory feature development workflow | [Development Workflow](../../docs/workflow.md) |

## Workflow

Keep Android reference guides in `mobile/docs/android/`. Use `mobile/docs/superpowers/` for Android milestone artifacts, not a second tree under `android/` or the repository-level `docs/`. Use the same `YYYY-MM-DD-android-m<N>-<topic>` stem for the spec (`-design.md`) and plan (`.md`); use `YYYY-MM-DD-android-m<N>-review.md` for verification evidence. Link each artifact here when written. A plan is not evidence of completion.

Every mobile milestone follows Orbit's mandatory [development workflow](../../docs/workflow.md):
1. Brainstorm & agree on design
2. Write and review spec under `mobile/docs/superpowers/specs/`
3. Write implementation plan under `mobile/docs/superpowers/plans/`
4. Write failing tests first (TDD), then implement
5. Verify with Gradle unit tests, Compose UI tests, static analysis (`ktlint`, `detekt`, Android Lint), and live emulator/device checks against the local backend
6. Record evidence in `mobile/docs/superpowers/reviews/`
