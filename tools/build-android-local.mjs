const env = { ...process.env, PROYECTA_ANDROID_VALIDATION: '1' };
for (const command of [
  [process.execPath, 'run', '--cwd', 'apps/ensayo', 'android:init'],
  [process.platform === 'win32' ? 'python' : 'python3', 'apps/ensayo/scripts/configure-android.py'],
  [process.execPath, 'run', '--cwd', 'apps/ensayo', 'android:apk'],
]) {
  const status = await Bun.spawn(command, { env, stdout: 'inherit', stderr: 'inherit' }).exited;
  if (status) process.exit(status);
}
