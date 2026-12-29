#!/bin/sh
# Puts the last commit on GitHub as one new snapshot. The history on this computer has a private email address in it and is never sent.
set -eu
cd "$(dirname "$0")/.."
project=chess-the-campaign
login=$(gh api user --jq .login)
email=$(gh api user --jq '"\(.id)+\(.login)@users.noreply.github.com"')
address="https://github.com/$login/$project.git"

# Everything that is committed, except the plan.
index=$(mktemp -d)/index
GIT_INDEX_FILE=$index git read-tree HEAD
GIT_INDEX_FILE=$index git rm -q --cached --ignore-unmatch plan.md
tree=$(GIT_INDEX_FILE=$index git write-tree)

# Nothing goes out that has the name of whoever's computer this is in it, or their email address.
for private in "$(basename "$HOME")" "$(git config user.email || true)"; do
  if [ -n "$private" ] && found=$(git grep -il -F -e "$private" "$tree"); then
    echo "Not published. These files have private details in them:" >&2
    echo "$found" >&2
    exit 1
  fi
done

before=$(git rev-parse -q --verify refs/heads/public || true)
if [ -n "$before" ] && [ "$(git rev-parse "$before^{tree}")" = "$tree" ]; then
  new=$before
else
  new=$(printf '%s\n\nCo-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>\n' "${1:-Chess: The Campaign}" |
    GIT_AUTHOR_NAME=$login GIT_AUTHOR_EMAIL=$email GIT_COMMITTER_NAME=$login GIT_COMMITTER_EMAIL=$email \
    git commit-tree "$tree" ${before:+-p "$before"})
  git update-ref refs/heads/public "$new"
fi
git -c credential.helper= -c credential.helper='!gh auth git-credential' push "$address" "$new:refs/heads/main"
