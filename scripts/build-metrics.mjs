import { appendFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

function measure(directory) {
  const files = readdirSync(directory, { recursive: true, withFileTypes: true }).filter(file => file.isFile());
  const bytes = files.reduce((sum, file) => sum + statSync(join(file.parentPath, file.name)).size, 0);
  return files.length + ' 个文件，' + (bytes / 1048576).toFixed(2) + ' MiB';
}

const report = ['_site', '_site/uploads', '_site/responsive']
  .map(dir => '- ' + dir + ' 共 ' + measure(dir)).join('\n');
console.log(report);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, '### 发布体积\n\n' + report + '\n');
