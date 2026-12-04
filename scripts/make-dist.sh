#!/usr/bin/env sh
# Builds the package and commits it, with dist/, on the `dist` branch, tagged
# `core-dist-v<version>`. Consumers depend on it with:
#   "@semanticatlas/core": "github:SemanticAtlas/semantic-atlas-core#core-dist-v<version>"
# The engine dependency must already point to a published engine tag (not file:).
# Nothing is pushed: push the branch and the tag yourself.
set -eu
cd "$(dirname "$0")/.."
[ -z "$(git status --porcelain)" ] || { echo "commit or stash your changes first" >&2; exit 1; }
engine=$(node -p "require('./package.json').dependencies['@semanticatlas/engine']")
case "$engine" in
	github:*) ;;
	*) echo "@semanticatlas/engine must point to a published tag, not '$engine'" >&2; exit 1 ;;
esac
version=$(node -p "require('./package.json').version")
tag="core-dist-v$version"
if git rev-parse -q --verify "refs/tags/$tag" >/dev/null; then echo "tag $tag already exists" >&2; exit 1; fi
source_sha=$(git rev-parse HEAD)

npm ci --silent
# A build does not remove files of a previous one (another branch): start from an empty dist/.
rm -rf dist
npm run build --silent

stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
cp -r dist LICENSE CHANGELOG.md "$stage/"
mkdir -p "$stage/docs" && cp docs/RELATIONS.md docs/ARCHITECTURE.md "$stage/docs/"
node -e '
const p = require("./package.json");
delete p.devDependencies; delete p.scripts;
p.files = ["dist", "docs"];
p.gitHead = process.argv[1];
require("fs").writeFileSync(process.argv[2] + "/package.json", JSON.stringify(p, null, "\t") + "\n");
' "$source_sha" "$stage"
cat > "$stage/README.md" <<README
# @semanticatlas/core $version (distribution)

Built package of [semantic-atlas-core](https://github.com/SemanticAtlas/semantic-atlas-core) at commit \`$source_sha\`. It depends on \`@semanticatlas/engine\` ($engine). See docs/ and the source repository.

\`\`\`json
"@semanticatlas/core": "github:SemanticAtlas/semantic-atlas-core#$tag"
\`\`\`
README

index=$(mktemp -u) # must not exist yet: git creates the index
GIT_INDEX_FILE="$index" git --work-tree="$stage" add -A
tree=$(GIT_INDEX_FILE="$index" git write-tree)
rm -f "$index"
parent=""
if git rev-parse -q --verify refs/heads/dist >/dev/null; then parent="-p $(git rev-parse refs/heads/dist)"; fi
# shellcheck disable=SC2086
commit=$(git commit-tree "$tree" $parent -m "dist: @semanticatlas/core $version

Built from $source_sha.

Assisted-by: AI

Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>")
git update-ref refs/heads/dist "$commit"
git tag -a "$tag" "$commit" -m "@semanticatlas/core $version (distribution, built from $source_sha)"
echo "dist commit $commit, tag $tag"
