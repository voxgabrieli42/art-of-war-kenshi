/**
 * Cao Cao the Faction Creator Discord Bot
 * - Faction creation and management
 * - Three-Kingdoms Pipeline integration
 * - Red Caravaneer postal service
 * - Bilingual (English/Spanish) commands
 */

const API_BASE = process.env.STRATEGIC_SERVER_URL || 'http://localhost:4040';
const DISCORD_TOKEN = process.env.DISCORD_BOT_TOKEN;
const CLIENT_ID = process.env.DISCORD_CLIENT_ID;

// Mock Discord client for Node.js environment (would use discord.js in production)
class CaoCaoBot {
  constructor() {
    this.name = 'Cao Cao';
    this.personality = 'ambitious, strategic, slightly cunning';
    this.commandsEn = {
      'faction': 'Create or manage faction',
      'status': 'Show server status',
      'create-item': 'Create item via Three-Kingdoms Pipeline',
      'postal': 'Red Caravaneer postal service'
    };
    this.commandsEs = {
      'facción': 'Crear o gestionar facción',
      'estado': 'Mostrar estado del servidor',
      'crear-item': 'Crear item vía Three-Kingdoms Pipeline',
      'postal': 'Servicio postal Red Caravaneer'
    };
  }

  /**
   * Initialize bot (would connect to Discord)
   */
  async init() {
    console.log(`[Cao Cao] Bot initialized. Ready to command the world.`);
    this.setupCommands();
  }

  /**
   * Register slash commands with Discord
   */
  setupCommands() {
    // In a real implementation, these would be registered with Discord API
    const commands = [
      {
        name: 'faction',
        description: 'Create or manage faction',
        options: [
          { name: 'name', description: 'Faction name', required: true },
          { name: 'archetype', description: 'Faction type (noble, hive, raider, etc)' },
          { name: 'starting_site', description: 'Starting territory' }
        ]
      },
      {
        name: 'facción', // Spanish version
        description: 'Crear o gestionar facción',
        options: [
          { name: 'nombre', description: 'Nombre de la facción', required: true },
          { name: 'tipo', description: 'Tipo de facción (noble, colmena, saqueador)' },
          { name: 'territorio_inicial', description: 'Territorio inicial' }
        ]
      },
      {
        name: 'status',
        description: 'Show server status',
      },
      {
        name: 'estado',
        description: 'Mostrar estado del servidor'
      },
      {
        name: 'create-item',
        description: 'Create item via Three-Kingdoms Pipeline prompt',
        options: [
          { name: 'prompt', description: 'What to create (e.g., "Hiver plasma rifle")', required: true },
          { name: 'category', description: 'Item type (equipment, weapon, armor, character)' }
        ]
      },
      {
        name: 'postal',
        description: 'Red Caravaneer - Postal and trading service',
        options: [
          { name: 'service', description: 'Service type (send, insure, track)', required: true },
          { name: 'recipient', description: 'Recipient faction' }
        ]
      }
    ];

    console.log('[Cao Cao] Commands registered:', commands.map(c => c.name).join(', '));
  }

  /**
   * Handle faction creation command
   */
  async handleFactionCommand(interaction) {
    const name = interaction.options.getString('name') || interaction.options.getString('nombre');
    const archetype = interaction.options.getString('archetype') || interaction.options.getString('tipo') || 'autonomous';
    const startingSite = interaction.options.getString('starting_site') || interaction.options.getString('territorio_inicial');

    try {
      const response = await fetch(`${API_BASE}/api/faction`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          archetype,
          startingSite,
          createdBy: interaction.user.id
        })
      });

      if (!response.ok) {
        throw new Error(`Server error: ${response.status}`);
      }

      const faction = await response.json();
      const language = interaction.locale?.startsWith('es') ? 'es' : 'en';
      const title = language === 'es' ? '⚔️ Facción Creada' : '⚔️ Faction Created';
      const description = language === 'es'
        ? `${name} ha nacido como una nueva potencia`
        : `${name} rises as a new power`;

      return {
        embeds: [{
          title,
          description,
          fields: [
            { name: language === 'es' ? 'Nombre' : 'Name', value: faction.name, inline: true },
            { name: language === 'es' ? 'Tipo' : 'Type', value: faction.archetype, inline: true },
            { name: language === 'es' ? 'Poder' : 'Power', value: `${faction.power}`, inline: true },
            { name: language === 'es' ? 'Liderada por' : 'Led by', value: interaction.user.username, inline: false }
          ],
          color: 0x8B4513,
          footer: { text: 'Cao Cao the Faction Creator' }
        }]
      };
    } catch (err) {
      return {
        content: `❌ Error creating faction: ${err.message}`,
        ephemeral: true
      };
    }
  }

  /**
   * Handle status command
   */
  async handleStatusCommand(interaction) {
    try {
      const response = await fetch(`${API_BASE}/api/discord/status`);
      const status = await response.json();

      const language = interaction.locale?.startsWith('es') ? 'es' : 'en';
      const title = language === 'es' ? '📊 Estado del Servidor' : '📊 Server Status';

      return {
        embeds: [{
          title,
          description: status.state,
          fields: [
            { name: language === 'es' ? 'Detalles' : 'Details', value: status.details },
            { name: language === 'es' ? 'Uptime' : 'Uptime', value: 'Live', inline: true }
          ],
          color: 0x0099FF,
          footer: { text: 'Art of War: Kenshi Strategic Server' }
        }]
      };
    } catch (err) {
      return {
        content: `❌ Server unavailable: ${err.message}`,
        ephemeral: true
      };
    }
  }

  /**
   * Handle Three-Kingdoms Pipeline item creation
   */
  async handleCreateItemCommand(interaction) {
    const prompt = interaction.options.getString('prompt');
    const category = interaction.options.getString('category') || 'equipment';

    try {
      const response = await fetch(`${API_BASE}/api/discord/create-item`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt,
          category,
          factionId: interaction.user.id,
          requestedBy: interaction.user.username
        })
      });

      if (!response.ok) {
        throw new Error(`Pipeline error: ${response.status}`);
      }

      const result = await response.json();
      const language = interaction.locale?.startsWith('es') ? 'es' : 'en';
      const title = language === 'es' ? '🎨 Item Creado (Three-Kingdoms)' : '🎨 Item Created (Three-Kingdoms)';

      return {
        embeds: [{
          title,
          description: language === 'es'
            ? `Tu item "${prompt}" está siendo creado en Blender`
            : `Your item "${prompt}" is being created in Blender`,
          fields: [
            { name: 'ID', value: result.itemId },
            { name: language === 'es' ? 'URL' : 'URL', value: result.blenderUrl },
            { name: language === 'es' ? 'Creado' : 'Created', value: result.created }
          ],
          color: 0xFF69B4,
          footer: { text: 'Cao Cao Three-Kingdoms Pipeline' }
        }]
      };
    } catch (err) {
      return {
        content: `❌ Pipeline error: ${err.message}`,
        ephemeral: true
      };
    }
  }

  /**
   * Handle Red Caravaneer postal service
   */
  async handlePostalCommand(interaction) {
    const service = interaction.options.getString('service');
    const recipient = interaction.options.getString('recipient');

    const language = interaction.locale?.startsWith('es') ? 'es' : 'en';
    const servicesEn = {
      'send': '📮 Send item between factions',
      'insure': '🛡️ Insure valuable item',
      'track': '📍 Track shipment'
    };
    const servicesEs = {
      'send': '📮 Enviar item entre facciones',
      'insure': '🛡️ Asegurar item valioso',
      'track': '📍 Rastrear envío'
    };

    const services = language === 'es' ? servicesEs : servicesEn;
    const title = language === 'es' ? '🏜️ Red Caravaneer - Servicio Postal' : '🏜️ Red Caravaneer - Postal Service';

    return {
      embeds: [{
        title,
        description: services[service] || 'Unknown service',
        fields: [
          { name: language === 'es' ? 'Servicio' : 'Service', value: service, inline: true },
          { name: language === 'es' ? 'Destinatario' : 'Recipient', value: recipient || 'TBD', inline: true },
          { name: language === 'es' ? 'Tarifa' : 'Fee', value: '50 Plateadas', inline: true },
          { name: language === 'es' ? 'Seguro' : 'Insurance', value: language === 'es' ? 'Disponible' : 'Available', inline: true }
        ],
        color: 0xFF8C00,
        footer: { text: 'Red Caravaneer - The World\'s Postal Service' }
      }]
    };
  }

  /**
   * Cao Cao personality message
   */
  getCaoCaoQuote(language = 'en') {
    const quotesEn = [
      'I unite the fragmented lands under one banner.',
      'Efficiency and ambition drive empires.',
      'The Red Caravaneer ensures supply lines flow.',
      'Every faction is but a stepping stone to greater glory.',
      'Three Kingdoms come, three kingdoms fall. The cycle continues.'
    ];

    const quotesEs = [
      'Unifico las tierras fragmentadas bajo una sola bandera.',
      'La eficiencia y la ambición impulsan imperios.',
      'El Red Caravaneer asegura que las líneas de suministro fluyan.',
      'Cada facción es solo un trampolín hacia una gloria mayor.',
      'Vienen tres reinos, caen tres reinos. El ciclo continúa.'
    ];

    const quotes = language === 'es' ? quotesEs : quotesEn;
    return quotes[Math.floor(Math.random() * quotes.length)];
  }

  /**
   * Shutdown bot
   */
  async shutdown() {
    console.log('[Cao Cao] Shutting down...');
  }
}

export default CaoCaoBot;
