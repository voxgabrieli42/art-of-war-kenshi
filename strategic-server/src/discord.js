/**
 * Discord Integration Module
 * - Webhooks for critical events (war declarations, territory changes)
 * - Rich Presence for connected players
 * - Three-Kingdoms Pipeline integration for Cao Cao faction
 */

export class DiscordIntegration {
  constructor(options = {}) {
    this.webhookUrl = options.webhookUrl || process.env.DISCORD_WEBHOOK_URL;
    this.botToken = options.botToken || process.env.DISCORD_BOT_TOKEN;
    this.clientId = options.clientId || process.env.DISCORD_CLIENT_ID;
    this.guildId = options.guildId || process.env.DISCORD_GUILD_ID;

    // Rich Presence config
    this.richPresenceEnabled = options.richPresenceEnabled !== false;
    this.richPresenceUpdateIntervalMs = options.richPresenceUpdateIntervalMs || 15000; // 15s minimum

    // Three-Kingdoms Pipeline config
    this.threeKingdomsEnabled = options.threeKingdomsEnabled !== false;
    this.threeKingdomsEndpoint = options.threeKingdomsEndpoint || 'http://localhost:5000';

    // Event tracking
    this.lastWarDeclaration = new Map(); // factionId -> timestamp
    this.lastTerritoryChange = new Map(); // territoryId -> timestamp
    this.playerPresence = new Map(); // playerId -> presence state

    this.logger = options.logger || console;
  }

  /**
   * Initialize Discord integration
   * Should be called after world is created
   */
  async init() {
    if (!this.webhookUrl) {
      this.logger.warn('Discord webhook URL not configured, skipping webhook setup');
    }

    if (this.richPresenceEnabled && this.botToken) {
      this.logger.log('[Discord] Rich Presence enabled');
    }

    if (this.threeKingdomsEnabled) {
      this.logger.log('[Discord] Three-Kingdoms Pipeline integration enabled');
    }
  }

  /**
   * Send webhook event to Discord
   */
  async sendWebhook(event) {
    if (!this.webhookUrl) return;

    try {
      const embed = this.formatEventEmbed(event);
      const payload = {
        username: 'Art of War',
        avatar_url: 'https://via.placeholder.com/128/8B4513/FFFFFF?text=AoW',
        embeds: [embed]
      };

      const response = await fetch(this.webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      if (!response.ok) {
        this.logger.error(`[Discord] Webhook failed: ${response.status} ${response.statusText}`);
      }
    } catch (err) {
      this.logger.error('[Discord] Webhook error:', err.message);
    }
  }

  /**
   * Format event as Discord embed
   */
  formatEventEmbed(event) {
    const baseEmbed = {
      timestamp: new Date().toISOString(),
      footer: { text: 'Art of War Kenshi' },
      color: 0x8B4513 // brown
    };

    switch (event.type) {
      case 'war_declaration': {
        const { declarer, defender, reason } = event;
        return {
          ...baseEmbed,
          title: '⚔️ WAR DECLARED',
          description: `${declarer} declared war on ${defender}`,
          fields: [
            { name: 'Aggressor', value: declarer, inline: true },
            { name: 'Defender', value: defender, inline: true },
            { name: 'Reason', value: reason || 'None specified', inline: false }
          ],
          color: 0xFF0000 // red
        };
      }

      case 'territory_captured': {
        const { faction, territory, previousOwner } = event;
        return {
          ...baseEmbed,
          title: '🏰 TERRITORY CAPTURED',
          description: `${faction} captured ${territory}`,
          fields: [
            { name: 'New Owner', value: faction, inline: true },
            { name: 'Territory', value: territory, inline: true },
            { name: 'Previous Owner', value: previousOwner || 'Unclaimed', inline: true }
          ],
          color: 0x00FF00 // green
        };
      }

      case 'faction_eliminated': {
        const { faction, killer } = event;
        return {
          ...baseEmbed,
          title: '💀 FACTION ELIMINATED',
          description: `${faction} has been destroyed`,
          fields: [
            { name: 'Faction', value: faction, inline: true },
            { name: 'Conquered By', value: killer || 'Unknown', inline: true }
          ],
          color: 0x000000 // black
        };
      }

      case 'alliance_formed': {
        const { faction1, faction2 } = event;
        return {
          ...baseEmbed,
          title: '🤝 ALLIANCE FORMED',
          description: `${faction1} and ${faction2} have formed an alliance`,
          fields: [
            { name: 'Faction 1', value: faction1, inline: true },
            { name: 'Faction 2', value: faction2, inline: true }
          ],
          color: 0x0000FF // blue
        };
      }

      default:
        return {
          ...baseEmbed,
          title: event.type,
          description: JSON.stringify(event),
          color: 0x808080 // gray
        };
    }
  }

  /**
   * Process world events and send to Discord
   */
  processWorldEvents(world, lastProcessedSeq) {
    if (!this.webhookUrl) return;

    const events = world.events.filter(e => e.seq > lastProcessedSeq);
    for (const event of events) {
      this.processEvent(world, event);
    }
  }

  /**
   * Handle individual world event
   */
  processEvent(world, worldEvent) {
    // War declaration
    if (worldEvent.category === 'war' && worldEvent.action === 'declare') {
      const { actor, target } = worldEvent;
      const lastDecl = this.lastWarDeclaration.get(actor) || 0;

      // Throttle to avoid spam (wait 5 minutes between declarations from same faction)
      if (Date.now() - lastDecl > 5 * 60 * 1000) {
        this.sendWebhook({
          type: 'war_declaration',
          declarer: actor,
          defender: target,
          reason: worldEvent.reason || null
        });
        this.lastWarDeclaration.set(actor, Date.now());
      }
    }

    // Territory captured
    if (worldEvent.category === 'territory' && worldEvent.action === 'captured') {
      const { actor: faction, target: territory, previousOwner } = worldEvent;
      const lastChange = this.lastTerritoryChange.get(territory) || 0;

      if (Date.now() - lastChange > 1000) { // 1s throttle per territory
        this.sendWebhook({
          type: 'territory_captured',
          faction,
          territory,
          previousOwner: previousOwner || null
        });
        this.lastTerritoryChange.set(territory, Date.now());
      }
    }

    // Faction eliminated
    if (worldEvent.category === 'faction' && worldEvent.action === 'eliminated') {
      const { actor: faction, target: killer } = worldEvent;
      this.sendWebhook({
        type: 'faction_eliminated',
        faction,
        killer: killer || null
      });
    }

    // Alliance formed
    if (worldEvent.category === 'diplomacy' && worldEvent.action === 'alliance_formed') {
      const { actor: faction1, target: faction2 } = worldEvent;
      this.sendWebhook({
        type: 'alliance_formed',
        faction1,
        faction2
      });
    }
  }

  /**
   * Update player Rich Presence
   */
  async updatePlayerPresence(playerId, presence) {
    if (!this.richPresenceEnabled || !this.botToken) return;

    this.playerPresence.set(playerId, {
      ...presence,
      lastUpdate: Date.now()
    });

    // In a full implementation, this would call Discord's Rich Presence API
    // For now, we just track it
  }

  /**
   * Get current state for Rich Presence
   */
  getRichPresenceState(world) {
    // Return a snapshot suitable for Rich Presence display
    const factions = world.chronicle.size;
    const territories = world.sites.size;
    const totalArmy = Array.from(world.chart.values()).reduce((sum, a) => sum + a.roster.size, 0);

    return {
      state: `${factions} factions | ${territories} territories`,
      details: `${totalArmy} soldiers fighting`,
      largeImage: {
        key: 'art-of-war-logo',
        text: 'Art of War: Kenshi Mod'
      },
      smallImage: {
        key: 'discord',
        text: 'Playing on Strategic Server'
      },
      startTimestamp: Math.floor(Date.now() / 1000)
    };
  }

  /**
   * Three-Kingdoms Pipeline: Create item from prompt
   */
  async createItemFromPrompt(prompt, factionId) {
    if (!this.threeKingdomsEnabled) {
      this.logger.warn('[Discord] Three-Kingdoms Pipeline not enabled');
      return null;
    }

    try {
      const response = await fetch(`${this.threeKingdomsEndpoint}/api/create-item`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt,
          factionId,
          category: 'equipment' // or 'character', 'weapon', 'armor'
        }),
        timeout: 30000
      });

      if (!response.ok) {
        throw new Error(`Pipeline failed: ${response.status}`);
      }

      const result = await response.json();
      this.logger.log('[Discord] Three-Kingdoms item created:', result.itemId);

      return {
        itemId: result.itemId,
        blenderUrl: `${this.threeKingdomsEndpoint}/items/${result.itemId}`,
        created: new Date().toISOString()
      };
    } catch (err) {
      this.logger.error('[Discord] Three-Kingdoms Pipeline error:', err.message);
      return null;
    }
  }

  /**
   * Cao Cao faction special: "Red Caravaneer" postal service
   */
  async createPostalService(world) {
    // Create a special faction for postal/trading
    // This integrates with Red Caravaneer bot
    const postalFaction = {
      name: 'Red Caravaneer Hive',
      archetype: 'nomadic_hive',
      description: 'Mysterious Hiver caravan acting as the world\'s postal service',
      power: 95, // very strong
      traits: {
        trader: true,
        courier: true,
        insurer: true
      }
    };

    return postalFaction;
  }

  /**
   * Shutdown Discord integration
   */
  async shutdown() {
    // Cleanup if needed
    this.playerPresence.clear();
  }
}

export default DiscordIntegration;
