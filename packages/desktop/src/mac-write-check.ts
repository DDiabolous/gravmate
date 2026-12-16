export function macWriteIssue(message: string) {
  if (/\bEPERM\b/i.test(message)) {
    return { error: '请在「App 管理」中允许 GravMate 修改 Antigravity。', needsAppManagement: true };
  }
  if (/\bEACCES\b/i.test(message)) {
    return { error: '请检查「App 管理」和 Antigravity 安装目录的写入权限。', needsAppManagement: true };
  }
  if (/\bEROFS\b/i.test(message)) return { error: '安装位置只读，请将 Antigravity 移到「应用程序」后重试。' };
  if (/\bENOSPC\b/i.test(message)) return { error: '磁盘空间不足，请释放空间后重试。' };
  if (/\b(?:EBUSY|ETXTBSY)\b/i.test(message)) return { error: '安装文件正被占用，请稍后重试。' };
  return undefined;
}
