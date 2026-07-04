# Pretends to be a version-manager snippet (like nvm or pyenv) that
# prepends itself onto PATH -- the classic case dotwhy exists to untangle.

export NVM_DIR="$HOME/.nvm-fake"
export PATH="$NVM_DIR/versions/node/v20/bin:$PATH"
