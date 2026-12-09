#!/bin/bash
# GravMate - Linux GUI (zenity/kdialog) + Terminal Manager
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
NODE_BIN="$ROOT_DIR/runtime/node"
HELPER_CJS="$ROOT_DIR/resources/patch-helper.cjs"
CLI_MJS="$ROOT_DIR/resources/cli.mjs"
RELEASES_FALLBACK_URL="https://github.com/DDiabolous/gravmate/releases"
CUSTOM_APP_PATH=""

format_short_version() {
  local raw="$1"
  if [[ "$raw" =~ ^[0-9]{4}\.([0-9]+\.[0-9]+\.[0-9]+)$ ]]; then
    printf '%s' "${BASH_REMATCH[1]}"
  else
    printf '%s' "$raw"
  fi
}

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

  local failed=0
  if [[ -n "$error" ]]; then
    message="$error"
    failed=1
  elif [[ -z "$latest" ]]; then
    message="检查更新失败，请稍后重试。"
    failed=1
  elif [[ -n "$url" ]]; then
    message="发现新版本 $latest"
  else
    message="已是最新版本。"
  fi

  if [[ "$mode" == "tui" ]]; then
    printf '%s\n' "$message"
    if [[ -n "$url" ]]; then
      printf '下载地址：%s\n' "$url"
    elif [[ "$failed" -eq 1 ]]; then
      printf '发布页：%s\n' "$RELEASES_FALLBACK_URL"
    fi
    read -r -p "按回车继续..." _ || true
  elif [[ -n "$url" ]]; then
    if zenity --question --no-markup --title="GravMate 更新" --text="$message" \
        --ok-label="前往下载" --cancel-label="关闭" 2>/dev/null; then
      xdg-open "$url" >/dev/null 2>&1 || zenity --info --no-markup --title="下载 GravMate" --text="$url" 2>/dev/null || true
    fi
  elif [[ "$failed" -eq 1 ]]; then
    if zenity --question --no-markup --title="GravMate 更新" --text="$message" \
        --ok-label="前往发布页" --cancel-label="关闭" 2>/dev/null; then
      xdg-open "$RELEASES_FALLBACK_URL" >/dev/null 2>&1 || zenity --info --no-markup --title="GravMate 发布页" --text="$RELEASES_FALLBACK_URL" 2>/dev/null || true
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
    local status_json auto_json err ver app_path is_patched updated has_backup has_loader can_rollback
    local applied_ver bundled_ver pending_ver auto_on summary auto_label
    status_json="$(run_helper status "$CUSTOM_APP_PATH")"
    auto_json="$(run_helper autostart-status)"
    err="$(parse_json_field "$status_json" 'd.error')"
    auto_on="$(parse_json_field "$auto_json" 'd.installed')"

    is_patched="false"
    updated="false"
    has_backup="false"
    has_loader="false"
    can_rollback="false"
    applied_ver=""
    bundled_ver=""
    pending_ver=""

    if [[ -n "$err" ]]; then
      summary="未检测到 Antigravity：$err"
    else
      ver="$(parse_json_field "$status_json" 'd.version')"
      app_path="$(parse_json_field "$status_json" 'd.appPath')"
      is_patched="$(parse_json_field "$status_json" 'd.isPatched')"
      updated="$(parse_json_field "$status_json" 'd.appUpdatedSincePatch')"
      has_backup="$(parse_json_field "$status_json" 'd.hasBackup')"
      has_loader="$(parse_json_field "$status_json" 'd.loaderVersion != null')"
      can_rollback="$(parse_json_field "$status_json" 'd.canRollback === true')"
      applied_ver="$(parse_json_field "$status_json" 'd.appliedPatchVersion')"
      bundled_ver="$(parse_json_field "$status_json" 'd.bundledPatchVersion')"
      pending_ver="$(parse_json_field "$status_json" 'd.pendingPayloadVersion')"

      local short_applied short_pending patch_line
      short_applied="$(format_short_version "${applied_ver:-$bundled_ver}")"
      short_pending="$(format_short_version "$pending_ver")"

      if [[ "$is_patched" == "true" ]]; then
        if [[ "$has_loader" != "true" ]]; then
          patch_line="需重新安装补丁（旧版 ${short_applied:-未知}）"
        elif [[ -n "$pending_ver" && "$pending_ver" != "$applied_ver" ]]; then
          patch_line="新补丁待生效（${short_applied} → ${short_pending}，重启 Antigravity 后生效）"
        else
          patch_line="补丁已生效 · ${short_applied:-已安装}"
        fi
      elif [[ "$updated" == "true" ]]; then
        patch_line="需重新安装补丁（Antigravity 已更新）"
      else
        patch_line="未安装补丁"
      fi
      summary="${patch_line}\nAntigravity ${ver} · ${app_path}"
    fi

    if [[ "$auto_on" == "true" ]]; then
      auto_label="关闭自动恢复补丁（systemd）"
    else
      auto_label="开启自动恢复补丁（systemd）"
    fi

    local items=()
    if [[ -n "$err" ]]; then
      items+=(TRUE "browse" "选择自定义 Antigravity 安装目录")
    elif [[ "$is_patched" != "true" || "$has_loader" != "true" ]]; then
      local install_desc="安装补丁（请先退出 Antigravity）"
      [[ "$updated" == "true" || "$has_loader" != "true" && "$is_patched" == "true" ]] && install_desc="重新安装补丁（请先退出 Antigravity）"
      items+=(TRUE "apply" "$install_desc")
      if [[ "$is_patched" == "true" && "$has_backup" == "true" ]]; then
        items+=(FALSE "restore" "卸载补丁并还原原版")
      fi
    else
      items+=(TRUE "patch-update" "更新补丁")
      if [[ "$can_rollback" == "true" ]]; then
        items+=(FALSE "patch-rollback" "回滚补丁")
      fi
      if [[ "$has_backup" == "true" ]]; then
        items+=(FALSE "restore" "卸载补丁并还原原版")
      fi
    fi

    items+=(FALSE "autostart" "$auto_label")
    if [[ -z "$err" ]]; then
      items+=(FALSE "browse" "选择自定义 Antigravity 安装目录")
    fi
    items+=(FALSE "update" "检查客户端更新")

    local choice
    choice="$(zenity --list --radiolist \
      --title="GravMate $manager_version" \
      --text="$summary" \
      --width=480 --height=395 \
      --column="选择" --column="操作" --column="说明" \
      "${items[@]}" \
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
      local t_applied t_pending t_patched t_loader t_updated
      t_patched="$(parse_json_field "$status_json" 'd.isPatched')"
      t_loader="$(parse_json_field "$status_json" 'd.loaderVersion != null')"
      t_updated="$(parse_json_field "$status_json" 'd.appUpdatedSincePatch')"
      t_applied="$(format_short_version "$(parse_json_field "$status_json" 'd.appliedPatchVersion || d.bundledPatchVersion')")"
      t_pending="$(format_short_version "$(parse_json_field "$status_json" 'd.pendingPayloadVersion')")"
      if [[ "$t_patched" == "true" ]]; then
        if [[ "$t_loader" != "true" ]]; then
          echo "补丁：需重新安装（旧版 ${t_applied:-未知}）"
        elif [[ -n "$t_pending" && "$t_pending" != "$t_applied" ]]; then
          echo "补丁：新补丁待生效（${t_applied} → ${t_pending}，重启后生效）"
        else
          echo "补丁：已生效 · ${t_applied:-已安装}"
        fi
      elif [[ "$t_updated" == "true" ]]; then
        echo "补丁：需重新安装（Antigravity 已更新）"
      else
        echo "补丁：未安装"
      fi
    fi
    echo "自动恢复：$(parse_json_field "$auto_json" 'd.installed ? "已开启 (systemd)" : "未开启"')"
    echo ""
    echo "  1) 应用插件（请先退出 Antigravity）"
    echo "  2) 还原原生"
    echo "  3) 开启/关闭后台自动恢复 (systemd)"
    echo "  4) 指定自定义安装目录"
    echo "  5) 更新补丁"
    echo "  6) 回滚补丁"
    echo "  7) 检查客户端更新"
    echo "  0) 退出"
    echo ""
    read -r -p "请选择 [0-7]: " choice || break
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
      4) read -r -p "请输入 Antigravity 安装目录: " CUSTOM_APP_PATH ;;
      5) change_payload tui patch-update ;;
      6) change_payload tui patch-rollback ;;
      7) check_update tui ;;
      0) break ;;
    esac
  done
}

if [[ $# -gt 0 ]]; then
  exec "$NODE_BIN" "$CLI_MJS" "$@"
fi

manager_version="$(parse_json_field "$(run_helper version)" 'd.version')"
manager_version="${manager_version:-（版本未知）}"
if [[ -f "$ROOT_DIR/resources/debug-build" ]]; then
  manager_version="${manager_version} debug"
fi

if [[ -n "${DISPLAY:-}${WAYLAND_DISPLAY:-}" ]] && command -v zenity >/dev/null 2>&1; then
  run_gui_zenity
else
  run_tui
fi
