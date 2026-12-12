# Discord Integration Setup Guide

Art of War Strategic Server now includes Discord integration for Rich Presence, webhooks, and the Cao Cao faction creator bot.

## Phase 1: Webhooks (MVP)

### Setup

1. **Create Discord Webhook**
   - Go to your Discord server → Server Settings → Webhooks
   - Click "Create Webhook"
   - Name: "Art of War"
   - Choose channel: #announcements (or dedicated #events channel)
   - Copy webhook URL

2. **Configure Environment**
   ```bash
   cp .env.example .env
   export DISCORD_WEBHOOK_URL="https://discordapp.com/api/webhooks/..."
   ```

3. **Start Server**
   ```bash
   node src/cli.js  # or npm run sim
   ```

4. **Test Webhook**
   - Trigger a war declaration in-game
   - Check Discord channel for embed message

### Events Published

- **War Declarations** - Aggressor, Defender, Reason
- **Territory Captured** - New Owner, Territory, Previous Owner
- **Faction Eliminated** - Faction, Conquered By
- **Alliance Formed** - Faction 1, Faction 2

---

## Phase 2: Rich Presence (In Progress)

Enable players to see game state directly in Discord profiles.

### Endpoints

**GET /api/discord/status** - Current server state for Rich Presence
```json
{
  "state": "12 factions | 120 territories",
  "details": "5,234 soldiers fighting",
  "largeImage": {
    "key": "art-of-war-logo",
    "text": "Art of War: Kenshi Mod"
  },
  "startTimestamp": 1702324800
}
```

---

## Phase 3: Cao Cao Bot (Bilingual)

The Cao Cao faction creator bot with English/Spanish commands.

### Available Commands

#### English
- `/faction` - Create faction
- `/status` - Show server status
- `/create-item` - Three-Kingdoms Pipeline item creation
- `/postal` - Red Caravaneer service

#### Spanish
- `/facción` - Crear facción
- `/estado` - Estado del servidor
- `/crear-item` - Crear item vía Three-Kingdoms
- `/postal` - Servicio postal Red Caravaneer

### Setup

1. **Register Bot with Discord**
   ```bash
   export DISCORD_BOT_TOKEN="your_bot_token"
   export DISCORD_CLIENT_ID="your_client_id"
   export DISCORD_GUILD_ID="your_guild_id"
   ```

2. **Authorize Bot**
   - Go to Discord Developer Portal
   - OAuth2 → URL Generator
   - Scopes: `bot`
   - Permissions: `Send Messages`, `Embed Links`, `Read Messages`
   - Copy generated URL and authorize in your server

3. **Commands Auto-Register**
   - Commands are auto-registered when bot starts
   - Users see them in `/` menu (supports both languages)

---

## Three-Kingdoms Pipeline Integration

Create Blender items from Discord prompts.

### Setup

1. **Start Three-Kingdoms Service**
   ```bash
   cd ~/three-kingdoms-pipeline
   python app.py --port 5000
   ```

2. **Configure Environment**
   ```bash
   export THREE_KINGDOMS_ENDPOINT="http://localhost:5000"
   export THREE_KINGDOMS_ENABLED=1
   ```

3. **Use Command**
   ```
   /create-item prompt: "Hiver plasma rifle"
   ```

### Response
- Item ID generated
- Blender rendering in progress
- URL provided to monitor creation

---

## Red Caravaneer Postal Service

Special faction that provides world-wide postal and trading services.

### Services

- **📮 Send** - Transfer items between factions
- **🛡️ Insure** - Protect valuable items in transit (cost: 5% of value)
- **📍 Track** - Monitor shipment status

### Implementation

Red Caravaneer is auto-created as a special Hiver faction with high power (95).
Access via `/postal` command in Cao Cao bot.

---

## Configuration Reference

```env
# Discord Webhooks
DISCORD_WEBHOOK_URL=https://discordapp.com/api/webhooks/...

# Cao Cao Bot
DISCORD_BOT_TOKEN=your_bot_token
DISCORD_CLIENT_ID=your_client_id
DISCORD_GUILD_ID=your_guild_id

# Three-Kingdoms Pipeline
THREE_KINGDOMS_ENABLED=1
THREE_KINGDOMS_ENDPOINT=http://localhost:5000

# Callback URL for bot to reach server
STRATEGIC_SERVER_URL=http://localhost:4040
```

---

## Troubleshooting

### Webhook not posting
- Check webhook URL is correct and not expired
- Verify Discord server has network access to this server
- Check server logs for webhook errors

### Bot commands not appearing
- Verify bot token and client ID are correct
- Ensure bot has permission in the Discord server
- Try restarting bot after adding to server

### Three-Kingdoms Pipeline timeout
- Verify service is running on configured port
- Check network connectivity
- Increase timeout in discord.js config if needed

---

## Roadmap

- [ ] Voice integration for real-time faction communications
- [ ] Shared Discord channels linked to in-game locations
- [ ] Automated reporting of economic data
- [ ] Interactive territory control map
- [ ] Leaderboards and achievements
