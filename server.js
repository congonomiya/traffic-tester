const express = require('express');
const axios = require('axios');
const cron = require('node-cron');
const { Throttle } = require('throttle');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

// 中间件
app.use(express.json());
app.use(express.static('public'));

// 全局状态
let taskStatus = {
  isRunning: false,
  currentTask: null,
  downloadedBytes: 0,
  startTime: null,
  tasks: []
};

let cronJobs = new Map();

// 合法的测试文件资源
const TEST_RESOURCES = [
  // 国际测速文件
  { name: 'SpeedTest-100MB', url: 'https://speed.hetzner.de/100MB.bin', size: '100MB' },
  { name: 'SpeedTest-1GB', url: 'https://speed.hetzner.de/1GB.bin', size: '1GB' },
  { name: 'SpeedTest-10MB', url: 'https://speed.hetzner.de/10MB.bin', size: '10MB' },
  
  // 其他公共测速文件
  { name: 'Cloudflare-100MB', url: 'https://bench.ovh.cloud/100MB.bin', size: '100MB' },
  { name: 'Linode-100MB', url: 'https://speedtest.atlanta.linode.com/100MB-atlanta.bin', size: '100MB' },
  
  // 开源项目文件
  { name: 'NodeJS-Linux-x64', url: 'https://nodejs.org/dist/latest-v20.x/node-v20.10.0-linux-x64.tar.gz', size: '~55MB' },
  { name: 'Alpine-Linux-ISO', url: 'https://dl-cdn.alpinelinux.org/alpine/edge/releases/x86_64/alpine-standard-3.18.2-x86_64.iso', size: '~130MB' }
];

// 下载资源但不保存到硬盘
async function downloadResource(url, speedLimit = null) {
  try {
    const response = await axios({
      method: 'get',
      url: url,
      responseType: 'stream',
      timeout: 600000, // 10分钟超时
      headers: {
        'User-Agent': 'Traffic-Tester/1.0 (compatible; bandwidth testing)'
      }
    });

    let downloadedBytes = 0;
    let stream = response.data;

    // 如果设置了速度限制，使用Throttle
    if (speedLimit && speedLimit > 0) {
      const throttle = new Throttle(speedLimit * 1024); // 转换为字节/秒
      stream = stream.pipe(throttle);
    }

    return new Promise((resolve, reject) => {
      stream.on('data', (chunk) => {
        downloadedBytes += chunk.length;
        taskStatus.downloadedBytes += chunk.length;
        // 数据直接丢弃，不写入硬盘
      });

      stream.on('end', () => {
        resolve(downloadedBytes);
      });

      stream.on('error', (error) => {
        reject(error);
      });
    });
  } catch (error) {
    if (error.code === 'ECONNABORTED') {
      throw new Error(`Download timed out (over 10 minutes): ${url}`);
    }
    throw new Error(`Download failed: ${error.message}`);
  }
}

// 执行批量下载任务
async function executeBatchDownload(config) {
  taskStatus.isRunning = true;
  taskStatus.startTime = Date.now();
  taskStatus.downloadedBytes = 0;
  taskStatus.currentTask = config;

  const { resources, repeat, speedLimit } = config;
  let totalDownloaded = 0;

  try {
    for (let i = 0; i < repeat; i++) {
      for (const resourceUrl of resources) {
        if (!taskStatus.isRunning) break;

        const resource = TEST_RESOURCES.find(r => r.url === resourceUrl);
        const resourceName = resource ? resource.name : resourceUrl.split('/').pop() || 'Unknown';

        console.log(`Downloading [Round ${i + 1}/${repeat}]: ${resourceName}`);

        try {
          const downloaded = await downloadResource(resourceUrl, speedLimit);
          totalDownloaded += downloaded;
          console.log(`  - Completed: ${formatBytes(downloaded)}`);
        } catch (e) {
          console.error(`  - ${e.message}`);
        }

        // 短暂延迟，避免请求过快
        await new Promise(resolve => setTimeout(resolve, 500));
      }
      if (!taskStatus.isRunning) break;
    }

    console.log(`✅ Task completed! Total traffic consumed: ${formatBytes(totalDownloaded)}`);
  } catch (error) {
    console.error('Task execution error:', error);
  } finally {
    taskStatus.isRunning = false;
    taskStatus.currentTask = null;
  }
}

// 格式化字节数
function formatBytes(bytes) {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}

// API路由
app.get('/api/resources', (req, res) => {
  res.json(TEST_RESOURCES);
});

app.get('/api/status', (req, res) => {
  const runtime = taskStatus.startTime ? Date.now() - taskStatus.startTime : 0;
  res.json({
    ...taskStatus,
    runtime: runtime,
    downloadedBytesFormatted: formatBytes(taskStatus.downloadedBytes),
    speed: runtime > 1000 ? formatBytes((taskStatus.downloadedBytes / runtime) * 1000) + '/s' : 'Calculating...'
  });
});

app.post('/api/start', async (req, res) => {
  if (taskStatus.isRunning) {
    return res.status(400).json({ error: 'Task already running' });
  }

  const { resources, repeat, speedLimit } = req.body;

  if (!resources || !Array.isArray(resources) || resources.length === 0) {
    return res.status(400).json({ error: 'Please select at least one resource' });
  }

  res.json({ message: 'Task started' });

  // 异步执行下载任务
  executeBatchDownload({
    resources,
    repeat: repeat || 1,
    speedLimit: speedLimit || 0
  });
});

app.post('/api/stop', (req, res) => {
  taskStatus.isRunning = false;
  res.json({ message: 'Task stopped' });
});

// 创建定时任务
app.post('/api/schedule/create', (req, res) => {
  const { id, cronExpression, resources, repeat, speedLimit, enabled } = req.body;

  if (!cronExpression || !resources || resources.length === 0) {
    return res.status(400).json({ error: 'Missing required parameters' });
  }

  if (!cron.validate(cronExpression)) {
    return res.status(400).json({ error: 'Invalid Cron expression' });
  }

  const taskId = id || Date.now().toString();
  const task = {
    id: taskId,
    cronExpression,
    resources,
    repeat: repeat || 1,
    speedLimit: speedLimit || 0,
    enabled: enabled !== false,
    createdAt: new Date().toISOString()
  };

  // 移除旧任务（如果存在）
  if (cronJobs.has(taskId)) {
    cronJobs.get(taskId).stop();
  }

  // 创建新的定时任务
  if (task.enabled) {
    const job = cron.schedule(cronExpression, () => {
      if (!taskStatus.isRunning) {
        console.log(`Executing scheduled task: ${taskId}`);
        executeBatchDownload({
          resources: task.resources,
          repeat: task.repeat,
          speedLimit: task.speedLimit
        });
      } else {
        console.log('Task already running, skipping scheduled trigger');
      }
    });
    cronJobs.set(taskId, job);
  }

  // 保存任务配置
  const existingIndex = taskStatus.tasks.findIndex(t => t.id === taskId);
  if (existingIndex >= 0) {
    taskStatus.tasks[existingIndex] = task;
  } else {
    taskStatus.tasks.push(task);
  }

  res.json({ message: 'Scheduled task created', task });
});

// 获取所有定时任务
app.get('/api/schedule/list', (req, res) => {
  res.json(taskStatus.tasks);
});

// 删除定时任务
app.delete('/api/schedule/:id', (req, res) => {
  const taskId = req.params.id;

  if (cronJobs.has(taskId)) {
    cronJobs.get(taskId).stop();
    cronJobs.delete(taskId);
  }

  taskStatus.tasks = taskStatus.tasks.filter(t => t.id !== taskId);

  res.json({ message: 'Scheduled task deleted' });
});

// 切换定时任务状态
app.post('/api/schedule/:id/toggle', (req, res) => {
  const taskId = req.params.id;
  const task = taskStatus.tasks.find(t => t.id === taskId);

  if (!task) {
    return res.status(404).json({ error: 'Task not found' });
  }

  task.enabled = !task.enabled;

  if (task.enabled) {
    const job = cron.schedule(task.cronExpression, () => {
      if (!taskStatus.isRunning) {
        executeBatchDownload({
          resources: task.resources,
          repeat: task.repeat,
          speedLimit: task.speedLimit
        });
      }
    });
    cronJobs.set(taskId, job);
  } else {
    if (cronJobs.has(taskId)) {
      cronJobs.get(taskId).stop();
      cronJobs.delete(taskId);
    }
  }

  res.json({ message: 'Task status updated', task });
});

// 创建简单的静态页面
app.get('/', (req, res) => {
  res.send(`
<!DOCTYPE html>
<html>
<head>
    <title>Traffic Tester</title>
    <meta charset="utf-8">
    <style>
        body { font-family: Arial, sans-serif; margin: 20px; }
        .container { max-width: 800px; margin: 0 auto; }
        .card { border: 1px solid #ddd; padding: 15px; margin: 10px 0; border-radius: 5px; }
        button { padding: 8px 15px; margin: 5px; cursor: pointer; }
        select, input { padding: 5px; margin: 5px; }
        .status { background: #e8f4fd; }
        .controls { background: #f0f8e8; }
        .resources { background: #fff8e8; }
    </style>
</head>
<body>
    <div class="container">
        <h1>🌐 Traffic Tester</h1>
        
        <div class="card status">
            <h3>📊 Status</h3>
            <div id="status-info">Loading...</div>
        </div>
        
        <div class="card controls">
            <h3>⚡ Manual Task</h3>
            <div>
                <select id="resource-select" multiple size="5" style="width: 100%;">
                    <!-- Populated by JS -->
                </select>
            </div>
            <div>
                <label>Repeat: <input type="number" id="repeat-input" value="1" min="1"></label>
                <label>Speed Limit (KB/s): <input type="number" id="speed-limit" value="0" min="0"></label>
            </div>
            <div>
                <button onclick="startTask()">Start Download</button>
                <button onclick="stopTask()">Stop Task</button>
            </div>
        </div>
        
        <div class="card resources">
            <h3>📋 Available Resources</h3>
            <div id="resources-list">Loading...</div>
        </div>
    </div>

    <script>
        // Auto-refresh status
        setInterval(updateStatus, 1000);
        updateResources();
        
        function updateStatus() {
            fetch('/api/status')
                .then(response => response.json())
                .then(data => {
                    document.getElementById('status-info').innerHTML = \`
                        <p><strong>Running:</strong> \${data.isRunning ? 'Yes' : 'No'}</p>
                        <p><strong>Total Downloaded:</strong> \${data.downloadedBytesFormatted}</p>
                        <p><strong>Current Speed:</strong> \${data.speed}</p>
                        <p><strong>Runtime:</strong> \${Math.floor(data.runtime / 1000)}s</p>
                    \`;
                })
                .catch(err => console.error('Status error:', err));
        }
        
        function updateResources() {
            fetch('/api/resources')
                .then(response => response.json())
                .then(resources => {
                    const select = document.getElementById('resource-select');
                    const list = document.getElementById('resources-list');
                    
                    select.innerHTML = '';
                    list.innerHTML = '';
                    
                    resources.forEach(res => {
                        const option = document.createElement('option');
                        option.value = res.url;
                        option.textContent = \`\${res.name} (\${res.size})\`;
                        select.appendChild(option);
                        
                        const div = document.createElement('div');
                        div.innerHTML = \`<strong>\${res.name}</strong>: \${res.size} - <a href="\${res.url}" target="_blank">View</a>\`;
                        list.appendChild(div);
                    });
                })
                .catch(err => console.error('Resources error:', err));
        }
        
        function startTask() {
            const selected = Array.from(document.getElementById('resource-select').selectedOptions)
                .map(opt => opt.value);
                
            if (selected.length === 0) {
                alert('Please select at least one resource');
                return;
            }
            
            const repeat = parseInt(document.getElementById('repeat-input').value) || 1;
            const speedLimit = parseInt(document.getElementById('speed-limit').value) || 0;
            
            fetch('/api/start', {
                method: 'POST',
                headers: {'Content-Type': 'application/json'},
                body: JSON.stringify({
                    resources: selected,
                    repeat: repeat,
                    speedLimit: speedLimit
                })
            })
            .then(response => response.json())
            .then(data => {
                console.log('Task started:', data);
                alert('Task started!');
            })
            .catch(err => {
                console.error('Start error:', err);
                alert('Error starting task');
            });
        }
        
        function stopTask() {
            fetch('/api/stop', {method: 'POST'})
                .then(response => response.json())
                .then(data => {
                    console.log('Task stopped:', data);
                    alert('Task stopped!');
                })
                .catch(err => {
                    console.error('Stop error:', err);
                    alert('Error stopping task');
                });
        }
    </script>
</body>
</html>
  `);
});

// 启动服务器
app.listen(PORT, () => {
  console.log(`🚀 Traffic Tester started`);
  console.log(`📡 Access: http://localhost:\${PORT}`);
  console.log(`⚙️  Port: \${PORT}`);
});