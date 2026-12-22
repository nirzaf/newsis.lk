#!/usr/bin/env bash
# Only committed files from a public NEWSIS revision can enter a source release.
set -euo pipefail
repo=nirzaf/newsis.lk
sha=$1
[[ $sha =~ ^[0-9a-f]{40}$ ]]
[[ $(git rev-parse --verify "$sha^{commit}") == "$sha" ]]
[[ $(gh api "repos/$repo/commits/$sha" --jq .sha) == "$sha" ]]
[[ $(gh api "repos/$repo" --jq .visibility) == public ]]
tag="source-$sha"
name="newsis-$sha.tar.gz"
dir=$(mktemp -d)
trap 'rm -rf "$dir"' EXIT
git ls-tree -r --name-only "$sha" > "$dir/paths"
if grep -Eiv '(^|/)\.env\.example$' "$dir/paths" |
  grep -Ei '(^|/)(\.env($|\.)|site_config\.json$|[^/]*\.(dump|sql|db|sqlite3?|key|pem|p12|bak)(\.gz)?$)' >/dev/null; then
  echo 'Review unexpected private file types before archiving.' >&2
  exit 1
fi
git archive --format=tar --prefix="newsis-$sha/" "$sha" | gzip -n > "$dir/$name"
(cd "$dir" && shasum -a 256 "$name" > SHA256SUMS)
if ! gh release view "$tag" --repo "$repo" >/dev/null 2>&1; then
  gh release create "$tag" "$dir/$name" "$dir/SHA256SUMS" \
    --repo "$repo" --target "$sha" --latest=false \
    --title "NEWSIS source backup · $sha" \
    --notes "Tracked source at $sha. Verify the downloaded archive with SHA256SUMS. Databases, uploaded business files and server configuration remain on the VPS."
fi
[[ $(gh api "repos/$repo/git/ref/tags/$tag" --jq .object.sha) == "$sha" ]]
gh release download "$tag" --repo "$repo" -p "$name" -p SHA256SUMS --dir "$dir/download"
(cd "$dir/download" && shasum -a 256 "$name" | cmp - SHA256SUMS)
# Compare uncompressed archives because compression may differ across runners.
gzip -dc "$dir/$name" > "$dir/original.tar"
gzip -dc "$dir/download/$name" | cmp - "$dir/original.tar"
echo "Verified GitHub Release $tag"
