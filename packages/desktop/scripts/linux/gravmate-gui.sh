#!/bin/bash
# GravMate - Linux GUI (zenity/kdialog) + Terminal Manager
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
NODE_BIN="$ROOT_DIR/runtime/node"
HELPER_CJS="$ROOT_DIR/resources/patch-helper.cjs"
CLI_MJS="$ROOT_DIR/resources/cli.mjs"
CUSTOM_APP_PATH=""

run_helper() {
  local op="$1"
  local app="${2:-}"
  local extra="${3:-}"
  if [[ -n "$extra" ]]; then
    "$NODE_BIN" "$HELPER_CJS" "$op" "$app" "$extra" 2>&1 || true
  elif [[ -n "$app" ]]; then
    "$NODE_BIN" "$HELPER_CJS" "$op" "$app" 2>&1 || true
  else
    "$NODE_BIN" "$HELPER_CJS" "$op" 2>&1 || true
  fi
}

parse_json_field() {
  local json="$1"
  local expr="$2"
  "$NODE_BIN" -e "try { const d = JSON.parse(process.argv[1]); const v = ($expr); console.log(v === undefined || v === null ? '' : String(v)); } catch { console.log(''); }" "$json"
}

proxy_config_path() {
  echo "${GRAVMATE_HOME_DIR:-$HOME/.gravmate}/network-proxy.json"
}

is_proxy_enabled() {
  local cfg
  cfg="$(proxy_config_path)"
  if [[ ! -f "$cfg" ]]; then
    echo "true"
    return
  fi
  "$NODE_BIN" -e "const fs = require('node:fs'); try { const d = JSON.parse(fs.readFileSync(process.argv[1], 'utf8')); console.log(d.mode === 'off' ? 'false' : 'true'); } catch { console.log('true'); }" "$cfg"
}

toggle_proxy_enabled() {
  local cfg next_mode
  cfg="$(proxy_config_path)"
  if [[ "$(is_proxy_enabled)" == "true" ]]; then
    next_mode="off"
  else
    next_mode="system"
  fi
  "$NODE_BIN" -e "const fs = require('node:fs'), path = require('node:path'); const p = process.argv[1]; fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, JSON.stringify({ mode: process.argv[2], customUrl: '' }, null, 2) + '\n', 'utf8');" "$cfg" "$next_mode"
}

check_update() {
  local mode="$1" result error latest url message
  if [[ "$mode" == "gui" ]]; then
    result="$(
      {
        { run_helper check-update >&3; echo 100; } |
          zenity --progress --pulsate --auto-close --no-cancel --title="检查 GravMate 更新" \
            --text="正在检查更新…" >/dev/null 2>&1 || true
      } 3>&1
    )"
  else
    echo "正在检查更新…"
    result="$(run_helper check-update)"
  fi
  error="$(parse_json_field "$result" 'd.error')"
  latest="$(parse_json_field "$result" 'd.latestVersion')"
  url="$(parse_json_field "$result" 'd.updateAvailable === true ? d.releaseUrl : ""')"

  if [[ -n "$error" ]]; then
    message="$error"
  elif [[ -z "$latest" ]]; then
    message="检查更新失败，请稍后重试。"
  elif [[ -n "$url" ]]; then
    message="发现新版本 $latest"
  else
    message="没有可用更新。"
  fi

  if [[ "$mode" == "tui" ]]; then
    printf '%s\n' "$message"
    if [[ -n "$url" ]]; then printf '下载地址：%s\n' "$url"; fi
    read -r -p "按回车继续..." _ || true
  elif [[ -n "$url" ]]; then
    if zenity --question --no-markup --title="GravMate 更新" --text="$message" \
        --ok-label="前往下载" --cancel-label="关闭" 2>/dev/null; then
      xdg-open "$url" >/dev/null 2>&1 || zenity --info --no-markup --title="下载 GravMate" --text="$url" 2>/dev/null || true
    fi
  else
    zenity --info --no-markup --title="GravMate 更新" --text="$message" 2>/dev/null || true
  fi
}

change_payload() {
  local mode="$1" operation="$2" result message
  if [[ "$mode" == "gui" && "$operation" == "patch-rollback" ]]; then
    zenity --question --title="回滚补丁" --text="重启 Antigravity 后切回上一可用版本。" 2>/dev/null || return 0
  fi
  result="$(run_helper "$operation" "$CUSTOM_APP_PATH")"
  message="$(parse_json_field "$result" 'd.message || d.error')"
  message="${message:-补丁操作失败。}"
  if [[ "$mode" == "gui" ]]; then
    zenity --info --no-markup --title="GravMate 补丁" --text="$message" 2>/dev/null || true
  else
    printf '%s\n' "$message"
    read -r -p "按回车继续..." _ || true
  fi
}

run_gui_zenity() {
  while true; do
    local status_json auto_json err ver app_path is_patched updated has_backup auto_on summary auto_label
    status_json="$(run_helper status "$CUSTOM_APP_PATH")"
    auto_json="$(run_helper autostart-status)"
    err="$(parse_json_field "$status_json" 'd.error')"
    auto_on="$(parse_json_field "$auto_json" 'd.installed')"

    if [[ -n "$err" ]]; then
      summary="未检测到 Antigravity：$err"
    else
      ver="$(parse_json_field "$status_json" 'd.version')"
      app_path="$(parse_json_field "$status_json" 'd.appPath')"
      is_patched="$(parse_json_field "$status_json" 'd.isPatched')"
      updated="$(parse_json_field "$status_json" 'd.appUpdatedSincePatch')"
      if [[ "$is_patched" == "true" && "$updated" == "true" ]]; then
        summary="Antigravity $ver（应用已更新，建议重新应用）\n目录：$app_path"
      elif [[ "$is_patched" == "true" ]]; then
        summary="Antigravity $ver（已应用插件 ✓）\n目录：$app_path"
      else
        summary="Antigravity $ver（未应用插件）\n目录：$app_path"
      fi
    fi

    if [[ "$auto_on" == "true" ]]; then
      auto_label="关闭后台自动恢复（systemd）"
    else
      auto_label="开启后台自动恢复（systemd）"
    fi

    local proxy_on proxy_label
    proxy_on="$(is_proxy_enabled)"
    if [[ "$proxy_on" == "true" ]]; then
      proxy_label="关闭自动代理优化（当前：跟随系统代理）"
    else
      proxy_label="开启自动代理优化（免 TUN，跟随系统代理）"
    fi

    local choice
    choice="$(zenity --list --radiolist \
      --title="GravMate $manager_version" \
      --text="$summary" \
      --width=480 --height=395 \
      --column="选择" --column="操作" --column="说明" \
      TRUE "apply" "应用插件（请先退出 Antigravity）" \
      FALSE "restore" "还原为原生 Antigravity" \
      FALSE "autostart" "$auto_label" \
      FALSE "proxy" "$proxy_label" \
      FALSE "browse" "选择自定义 Antigravity 安装目录" \
      FALSE "patch-update" "更新补丁" \
      FALSE "patch-rollback" "回滚补丁" \
      FALSE "update" "检查客户端更新" \
      2>/dev/null || true)"

    [[ -z "$choice" ]] && break

    case "$choice" in
      apply)
        local res rerr
        res="$(run_helper apply "$CUSTOM_APP_PATH")"
        rerr="$(parse_json_field "$res" 'd.error')"
        if [[ -n "$rerr" ]]; then
          zenity --error --title="应用失败" --text="$rerr" 2>/dev/null || true
        else
          zenity --info --title="完成" --text="插件应用成功！请重新打开 Antigravity。" 2>/dev/null || true
        fi
        ;;
      restore)
        local res rerr
        res="$(run_helper restore "$CUSTOM_APP_PATH")"
        rerr="$(parse_json_field "$res" 'd.error')"
        if [[ -n "$rerr" ]]; then
          zenity --error --title="还原失败" --text="$rerr" 2>/dev/null || true
        else
          zenity --info --title="完成" --text="已无损还原为原生 Antigravity。" 2>/dev/null || true
        fi
        ;;
      autostart)
        local res rerr
        if [[ "$auto_on" == "true" ]]; then
          res="$(run_helper autostart-uninstall)"
        else
          res="$(run_helper autostart-install "$CUSTOM_APP_PATH" "$CLI_MJS")"
        fi
        rerr="$(parse_json_field "$res" 'd.error')"
        if [[ -n "$rerr" ]]; then
          zenity --error --title="设置失败" --text="$rerr" 2>/dev/null || true
        fi
        ;;
      proxy)
        toggle_proxy_enabled
        if [[ "$(is_proxy_enabled)" == "true" ]]; then
          zenity --info --title="已开启" --text="已开启自动代理优化（跟随系统代理），重启 Antigravity 后生效。" 2>/dev/null || true
        else
          zenity --info --title="已关闭" --text="已关闭自动代理优化，重启 Antigravity 后生效。" 2>/dev/null || true
        fi
        ;;
      browse)
        local picked
        picked="$(zenity --file-selection --directory --title="选择 Antigravity 安装目录" 2>/dev/null || true)"
        [[ -n "$picked" ]] && CUSTOM_APP_PATH="$picked"
        ;;
      patch-update|patch-rollback) change_payload gui "$choice" ;;
      update) check_update gui ;;
    esac
  done
}

run_tui() {
  while true; do
    clear || true
    echo "=========================================="
    echo "         GravMate $manager_version (Linux)"
    echo "=========================================="
    local status_json auto_json err
    status_json="$(run_helper status "$CUSTOM_APP_PATH")"
    auto_json="$(run_helper autostart-status)"
    err="$(parse_json_field "$status_json" 'd.error')"
    if [[ -n "$err" ]]; then
      echo "状态：未检测到 Antigravity ($err)"
    else
      echo "版本：Antigravity $(parse_json_field "$status_json" 'd.version')"
      echo "目录：$(parse_json_field "$status_json" 'd.appPath')"
      echo "补丁：$(parse_json_field "$status_json" 'd.isPatched ? (d.appUpdatedSincePatch ? "已更新待修复" : "已应用 ✓") : "未应用"')"
    fi
    echo "自动恢复：$(parse_json_field "$auto_json" 'd.installed ? "已开启 (systemd)" : "未开启"')"
    echo "自动代理：$([[ "$(is_proxy_enabled)" == "true" ]] && echo "已开启（免 TUN，跟随系统代理）" || echo "已关闭")"
    echo ""
    echo "  1) 应用插件（请先退出 Antigravity）"
    echo "  2) 还原原生"
    echo "  3) 开启/关闭后台自动恢复 (systemd)"
    echo "  4) 开启/关闭自动代理优化（免 TUN）"
    echo "  5) 指定自定义安装目录"
    echo "  6) 更新补丁"
    echo "  7) 回滚补丁"
    echo "  8) 检查客户端更新"
    echo "  0) 退出"
    echo ""
    read -r -p "请选择 [0-8]: " choice || break
    case "$choice" in
      1) run_helper apply "$CUSTOM_APP_PATH"; read -r -p "按回车继续..." _ ;;
      2) run_helper restore "$CUSTOM_APP_PATH"; read -r -p "按回车继续..." _ ;;
      3)
        if [[ "$(parse_json_field "$auto_json" 'd.installed')" == "true" ]]; then
          run_helper autostart-uninstall
        else
          run_helper autostart-install "$CUSTOM_APP_PATH" "$CLI_MJS"
        fi
        read -r -p "按回车继续..." _
        ;;
      4)
        toggle_proxy_enabled
        echo "已更新自动代理设置，重启 Antigravity 后生效。"
        read -r -p "按回车继续..." _
        ;;
      5) read -r -p "请输入 Antigravity 安装目录: " CUSTOM_APP_PATH ;;
      6) change_payload tui patch-update ;;
      7) change_payload tui patch-rollback ;;
      8) check_update tui ;;
      0) break ;;
    esac
  done
}

if [[ $# -gt 0 ]]; then
  exec "$NODE_BIN" "$CLI_MJS" "$@"
fi

manager_version="$(parse_json_field "$(run_helper version)" 'd.version')"
manager_version="${manager_version:-（版本未知）}"

if [[ -n "${DISPLAY:-}${WAYLAND_DISPLAY:-}" ]] && command -v zenity >/dev/null 2>&1; then
  run_gui_zenity
else
  run_tui
fi
