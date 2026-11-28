# Semantic Atlas core: main entry points. Run `just` to list them.

default:
    @just --list

# Install the pinned development dependencies
install:
    npm ci

# Type check without emitting
typecheck:
    npm run typecheck

# Lint (strict type-checked rules, browser-only constraints)
lint:
    npm run lint

# Unit and property tests
test:
    npm test

# Compile the package to dist/
build:
    npm run build

# Regenerate llms.txt and llms-full.txt from the documentation
docs:
    npm run docs:llms

# Everything CI runs; run it before committing
check: lint typecheck test build docs

# Build the distribution commit (dist branch) and tag core-dist-v<version>; pushes nothing
dist:
    ./scripts/make-dist.sh
