#!/bin/sh
# 寓控中枢 一键更新
#
#   ./update.sh            GitHub 上有新代码才更新（先备份 data 目录）
#   ./update.sh --check    只检查，不更新
#   ./update.sh --force    没有新代码也重新构建
#   ./update.sh --cron     安装定时任务：每天凌晨 4:00 自动运行一次
#   ./update.sh --uncron   取消定时任务
#
# 国内服务器拉不到 Docker 镜像时，在本目录建一个 .env 文件（docker compose 会自动读取）：
#   NODE_IMAGE=docker.m.daocloud.io/library/node:22-alpine
#   NPM_REGISTRY=https://registry.npmmirror.com
set -eu

cd "$(dirname "$0")"
DIR=$(pwd)
PORT=${PORT:-8099}
KEEP_BACKUPS=5
MARK='# ha-deck update.sh'

log() { echo "[$(date '+%Y-%m-%d %H:%M:%S')] $*"; }
die() { log "失败：$*"; exit 1; }
version() { sed -n 's/^  "version": "\(.*\)",$/\1/p' package.json | head -n 1; }

# root 直接运行；普通用户在没有 docker 权限时用 sudo
SUDO=''
if [ "$(id -u)" != 0 ] && ! docker info >/dev/null 2>&1; then SUDO='sudo'; fi
if $SUDO docker compose version >/dev/null 2>&1; then DC="$SUDO docker compose"
elif command -v docker-compose >/dev/null 2>&1; then DC="$SUDO docker-compose"
else die '没有找到 docker compose，请先安装 Docker'; fi

case "${1:-}" in
  --cron)
    command -v crontab >/dev/null 2>&1 || die '这台机器没有 crontab'
    [ -z "$SUDO" ] || log '提示：当前用户需要 sudo 才能用 Docker，定时任务里的 sudo 会因为要密码而失败。建议用 root 运行 ./update.sh --cron，或把当前用户加入 docker 组。'
    ( crontab -l 2>/dev/null | grep -v "$MARK" || true; echo "0 4 * * * $DIR/update.sh >> $DIR/update.log 2>&1 $MARK" ) | crontab -
    log "已设置：每天 4:00 自动检查更新，日志在 $DIR/update.log"
    exit 0 ;;
  --uncron)
    ( crontab -l 2>/dev/null | grep -v "$MARK" || true ) | crontab -
    log '已取消自动更新'
    exit 0 ;;
  --check|--force|'') ;;
  *) sed -n '2,13p' "$0"; exit 1 ;;
esac

[ -d .git ] || die '这个目录不是用 git clone 下载的，没法自动更新。请用 git clone 重新下载项目。'

log "检查 GitHub 上的新代码…"
git fetch --quiet origin || die '连不上 GitHub。私有仓库需要先保存访问令牌：git config --global credential.helper store，然后手动运行一次 git pull 输入令牌'
LOCAL=$(git rev-parse HEAD)
REMOTE=$(git rev-parse '@{u}') || die '当前分支没有对应的远程分支'
CUR=$(version)

if [ "$LOCAL" = "$REMOTE" ]; then
  log "已是最新版本（$CUR）"
  [ "${1:-}" = --force ] || exit 0
else
  NEW=$(git show "$REMOTE:package.json" | sed -n 's/^  "version": "\(.*\)",$/\1/p' | head -n 1)
  log "有新版本：$CUR → ${NEW:-?}"
  git --no-pager log --oneline "$LOCAL..$REMOTE" | head -n 20
  [ "${1:-}" = --check ] && exit 0
fi

# 备份数据目录
if [ -d data ]; then
  mkdir -p backups
  B="backups/data-$(date +%Y%m%d-%H%M%S).tar.gz"
  $SUDO tar -czf "$B" data || die '备份 data 目录失败'
  log "已备份数据：$B"
  # 只保留最近几份
  ls -1t backups/data-*.tar.gz 2>/dev/null | tail -n +$((KEEP_BACKUPS + 1)) | while read -r f; do $SUDO rm -f "$f"; done
fi

if [ "$LOCAL" != "$REMOTE" ]; then
  if ! git pull --ff-only --quiet; then
    log '你在服务器上改过项目里的文件，和 GitHub 上的新代码冲突了。改动的文件：'
    git status --short
    die '可以先运行 git stash 暂存这些改动，再运行 ./update.sh'
  fi
  log "代码已更新到 $(version)"
fi

log '重新构建并启动（第一次可能要几分钟）…'
$DC up -d --build || die "构建失败。回到更新前的版本：git reset --hard $LOCAL && ./update.sh --force"

# 等服务起来
i=0
while [ $i -lt 30 ]; do
  if out=$( (curl -fsS "http://127.0.0.1:$PORT/api/health" || wget -qO- "http://127.0.0.1:$PORT/api/health") 2>/dev/null ); then
    log "更新完成，服务正在运行：$out"
    $SUDO docker image prune -f >/dev/null 2>&1 || true
    exit 0
  fi
  i=$((i + 1)); sleep 2
done
die "服务没有正常启动。查看日志：$DC logs --tail 50。回到更新前的版本：git reset --hard $LOCAL && ./update.sh --force"
