# Traffic Tester

A network bandwidth testing tool that uses public test files to measure server download speeds. Designed for legitimate network performance testing.

## ✨ Features

- 🚀 **Stream download**: Downloads data directly to memory buffer and discards it, not saving to disk
- ⏰ **Scheduled tasks**: Support for Cron expressions to run tests periodically
- 🎯 **Speed limiting**: Set download speed limits (KB/s)
- 📊 **Real-time monitoring**: Web interface showing download progress and speed
- 🌐 **Public test files**: Uses legitimate public test files from providers like Hetzner, OVH, Linode
- 💻 **Modern interface**: Responsive design accessible from mobile and desktop

## 📋 Test Resources

Pre-configured with legitimate public test files:

- Hetzner Speedtest files (10MB, 100MB, 1GB)
- OVH Benchmark files
- Linode Speedtest files
- Popular open-source software binaries

## 🚀 Quick Start

### 1. Install Dependencies

```bash
npm install
```

### 2. Start Service

```bash
npm start
```

Or development mode (auto-restart):

```bash
npm run dev
```

### 3. Access Interface

Open your browser to: `http://localhost:3000`

Default port is 3000, modifiable via `PORT` environment variable.

## 📖 Usage Guide

### Manual Tasks

1. Select CDN resources to download on the "Manual Task" section
2. Set repeat count (number of times to download each resource)
3. Set speed limit (0 for unlimited)
4. Click "Start Download"

### Scheduled Tasks

1. Switch to the scheduled tasks section (via API)
2. Input Cron expression
3. Select resources, set repeat count and speed
4. Create scheduled task

#### Cron Expression Examples

```
0 */30 * * * *    # Execute every 30 minutes
0 0 */2 * * *     # Execute every 2 hours
0 0 9,21 * * *    # Execute at 9am and 9pm daily
0 0 0 * * *       # Execute at midnight daily
```

Format: Second Minute Hour Day Month Weekday

## 🔧 API Endpoints

### Get Resource List
```
GET /api/resources
```

### Get Task Status
```
GET /api/status
```

### Start Manual Task
```
POST /api/start
Body: {
  "resources": ["url1", "url2"],
  "repeat": 10,
  "speedLimit": 0
}
```

### Stop Task
```
POST /api/stop
```

### Create Scheduled Task
```
POST /api/schedule/create
Body: {
  "cronExpression": "0 */30 * * * *",
  "resources": ["url1", "url2"],
  "repeat": 5,
  "speedLimit": 0,
  "enabled": true
}
```

## 🚨 Important Notes

1. **Traffic Consumption**: This tool consumes server download bandwidth, ensure adequate traffic allowance
2. **Speed Settings**: Set appropriate speed limits based on your server's bandwidth
3. **Responsible Usage**: Use only with public test files, respect server resources
4. **Network Testing Only**: Intended for legitimate network performance testing

## 🛠️ Tech Stack

- **Backend**: Node.js + Express
- **Scheduler**: node-cron
- **HTTP Client**: Axios
- **Flow Control**: Throttle
- **Frontend**: Native HTML/CSS/JavaScript

## 📝 License

MIT License

## 🤝 Contributions

Issues and Pull Requests welcome!