const env = { ...process.env, PROYECTA_ANDROID_VALIDATION: '1' };
const bun = process.execPath;
const ensayo = [bun, 'run', '--cwd', 'apps/ensayo'];
const product = Bun.argv.includes('--dev') ? [...ensayo, 'tauri', 'android', 'dev'] : [...ensayo, 'android:apk'];
for (const command of [
  [...ensayo, 'android:init'],
  [process.platform === 'win32' ? 'python' : 'python3', 'apps/ensayo/scripts/configure-android.py'],
  product,
]) {
  const status = await Bun.spawn(command, { env, stdout: 'inherit', stderr: 'inherit' }).exited;
  if (status) process.exit(status);
}
