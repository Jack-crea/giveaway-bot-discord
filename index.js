const { Client, GatewayIntentBits, ActionRowBuilder, ButtonBuilder, ButtonStyle, SlashCommandBuilder, REST, Routes, EmbedBuilder } = require('discord.js');
const express = require('express');

const activeGiveaways = new Map();

function parseDuration(input) {
  const match = input.match(/^(\d+)\s*(s|m|h|d)?$/i);
  if (!match) return null;
  
  const value = parseInt(match[1]);
  const unit = (match[2] || 'm').toLowerCase();
  
  switch (unit) {
    case 's': return value * 1000;
    case 'm': return value * 60 * 1000;
    case 'h': return value * 60 * 60 * 1000;
    case 'd': return value * 24 * 60 * 60 * 1000;
    default: return value * 60 * 1000;
  }
}

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds
  ]
});

client.once('ready', async () => {
  console.log(`Logged in as ${client.user.tag}!`);
  
  const commands = [
    new SlashCommandBuilder()
      .setName('giveaway')
      .setDescription('Start a new giveaway')
      .addStringOption(option =>
        option.setName('name')
          .setDescription('Name of the giveaway')
          .setRequired(true))
      .addStringOption(option =>
        option.setName('duration')
          .setDescription('Duration (e.g., 30s, 5m, 2h, 1d)')
          .setRequired(true)),
    new SlashCommandBuilder()
      .setName('gend')
      .setDescription('End a giveaway and announce winner'),
    new SlashCommandBuilder()
      .setName('gedit')
      .setDescription('Edit an active giveaway')
      .addStringOption(option =>
        option.setName('name')
          .setDescription('New name for the giveaway')
          .setRequired(false))
      .addStringOption(option =>
        option.setName('duration')
          .setDescription('New duration (e.g., 30s, 5m, 2h, 1d)')
          .setRequired(false))
  ].map(command => command.toJSON());

  const rest = new REST({ version: '10' }).setToken(process.env.TOKEN);
  
  try {
    await rest.put(
      Routes.applicationCommands(client.user.id),
      { body: commands }
    );
    console.log('Slash commands registered!');
  } catch (error) {
    console.error('Error registering commands:', error);
  }
});

client.on('interactionCreate', async (interaction) => {
  if (interaction.isChatInputCommand()) {
    if (interaction.commandName === 'giveaway') {
      const name = interaction.options.getString('name');
      const durationInput = interaction.options.getString('duration');
      const durationMs = parseDuration(durationInput);
      
      if (!durationMs) {
        return interaction.reply({ 
          content: 'Invalid duration format! Use: 30s, 5m, 2h, or 1d', 
          ephemeral: true 
        });
      }
      
      const endTime = Date.now() + durationMs;
      const giveawayId = `giveaway_${Date.now()}`;
      
      const embed = new EmbedBuilder()
        .setTitle(`🎁 ${name}`)
        .setDescription(`Click the button to enter!\n\n⏰ Ends: <t:${Math.floor(endTime / 1000)}:R>`)
        .setColor(0x5865F2)
        .addFields({ name: 'Entries', value: '0', inline: true })
        .addFields({ name: 'Participants', value: '0', inline: true });
      
      const button = new ButtonBuilder()
        .setCustomId(giveawayId)
        .setLabel('🎉 Enter Giveaway')
        .setStyle(ButtonStyle.Primary);
      
      const row = new ActionRowBuilder().addComponents(button);
      
      await interaction.reply({
        embeds: [embed],
        components: [row]
      });
      
      const message = await interaction.fetchReply();
      
      activeGiveaways.set(giveawayId, {
        name: name,
        totalEntries: 0,
        participants: new Set(),
        endTime: endTime,
        ended: false,
        channelId: interaction.channelId,
        messageId: message.id,
        interaction: interaction
      });
      
      setTimeout(async () => {
        const giveaway = activeGiveaways.get(giveawayId);
        if (giveaway && !giveaway.ended) {
          giveaway.ended = true;
          
          const disabledButton = new ButtonBuilder()
            .setCustomId(giveawayId)
            .setLabel('🎉 Giveaway Ended')
            .setStyle(ButtonStyle.Secondary)
            .setDisabled(true);
          
          const disabledRow = new ActionRowBuilder().addComponents(disabledButton);
          
          const endEmbed = new EmbedBuilder()
            .setTitle(`🎁 ${giveaway.name} - ENDED`)
            .setDescription(`The giveaway has ended!`)
            .setColor(0xED4245)
            .addFields({ name: 'Total Entries', value: `${giveaway.totalEntries}`, inline: true })
            .addFields({ name: 'Participants', value: `${giveaway.totalEntries}`, inline: true });
          
          try {
            await interaction.editReply({
              embeds: [endEmbed],
              components: [disabledRow]
            });
          } catch (error) {
            console.error('Could not edit giveaway message:', error);
          }
        }
      }, durationMs);
    }
    
    if (interaction.commandName === 'gend') {
      const activeList = Array.from(activeGiveaways.entries()).filter(([id, g]) => !g.ended);
      
      if (activeList.length === 0) {
        return interaction.reply({ content: 'No active giveaways to end!', ephemeral: true });
      }
      
      const [giveawayId, giveaway] = activeList[activeList.length - 1];
      giveaway.ended = true;
      
      const participantsList = Array.from(giveaway.participants);
      let winnerText = 'No participants entered!';
      
      if (participantsList.length > 0) {
        const winnerId = participantsList[Math.floor(Math.random() * participantsList.length)];
        winnerText = `🎉 Winner: <@${winnerId}>`;
      }
      
      const disabledButton = new ButtonBuilder()
        .setCustomId(giveawayId)
        .setLabel('🎉 Giveaway Ended')
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(true);
      
      const disabledRow = new ActionRowBuilder().addComponents(disabledButton);
      
      const endEmbed = new EmbedBuilder()
        .setTitle(`🎁 ${giveaway.name} - ENDED`)
        .setDescription(`The giveaway has ended!\n\n${winnerText}`)
        .setColor(0xED4245)
        .addFields({ name: 'Total Entries', value: `${giveaway.totalEntries}`, inline: true })
        .addFields({ name: 'Participants', value: `${giveaway.totalEntries}`, inline: true });
      
      try {
        await giveaway.interaction.editReply({
          embeds: [endEmbed],
          components: [disabledRow]
        });
        await interaction.reply({ content: `Giveaway "${giveaway.name}" ended!\n${winnerText}`, ephemeral: false });
      } catch (error) {
        await interaction.reply({ content: 'Could not end giveaway. It may have already ended.', ephemeral: true });
      }
    }
    
    if (interaction.commandName === 'gedit') {
      const activeList = Array.from(activeGiveaways.entries()).filter(([id, g]) => !g.ended);
      
      if (activeList.length === 0) {
        return interaction.reply({ content: 'No active giveaways to edit!', ephemeral: true });
      }
      
      const [giveawayId, giveaway] = activeList[activeList.length - 1];
      
      const newName = interaction.options.getString('name');
      const newDurationInput = interaction.options.getString('duration');
      
      if (!newName && !newDurationInput) {
        return interaction.reply({ content: 'Please provide a new name or duration to edit!', ephemeral: true });
      }
      
      if (newName) {
        giveaway.name = newName;
      }
      
      if (newDurationInput) {
        const newDurationMs = parseDuration(newDurationInput);
        if (!newDurationMs) {
          return interaction.reply({ content: 'Invalid duration format! Use: 30s, 5m, 2h, or 1d', ephemeral: true });
        }
        giveaway.endTime = Date.now() + newDurationMs;
      }
      
      const button = new ButtonBuilder()
        .setCustomId(giveawayId)
        .setLabel('🎉 Enter Giveaway')
        .setStyle(ButtonStyle.Primary);
      
      const row = new ActionRowBuilder().addComponents(button);
      
      const updatedEmbed = new EmbedBuilder()
        .setTitle(`🎁 ${giveaway.name}`)
        .setDescription(`Click the button to enter!\n\n⏰ Ends: <t:${Math.floor(giveaway.endTime / 1000)}:R>`)
        .setColor(0x5865F2)
        .addFields({ name: 'Entries', value: `${giveaway.totalEntries}`, inline: true })
        .addFields({ name: 'Participants', value: `${giveaway.totalEntries}`, inline: true });
      
      try {
        await giveaway.interaction.editReply({
          embeds: [updatedEmbed],
          components: [row]
        });
        await interaction.reply({ content: `Giveaway updated! New name: "${giveaway.name}"`, ephemeral: true });
      } catch (error) {
        await interaction.reply({ content: 'Could not edit giveaway.', ephemeral: true });
      }
    }
  }
  
  if (interaction.isButton()) {
    const giveaway = activeGiveaways.get(interaction.customId);
    
    if (!giveaway) {
      return interaction.reply({ content: 'This giveaway no longer exists.', ephemeral: true });
    }
    
    if (giveaway.ended) {
      return interaction.reply({ content: 'This giveaway has ended!', ephemeral: true });
    }
    
    if (giveaway.participants.has(interaction.user.id)) {
      return interaction.reply({ content: 'You have already entered this giveaway!', ephemeral: true });
    }
    
    const randomEntries = Math.floor(Math.random() * (17 - 12 + 1)) + 12;
    giveaway.participants.add(interaction.user.id);
    
    const button = new ButtonBuilder()
      .setCustomId(interaction.customId)
      .setLabel('🎉 Enter Giveaway')
      .setStyle(ButtonStyle.Primary);
    
    const row = new ActionRowBuilder().addComponents(button);
    
    const startingEntries = giveaway.totalEntries;
    giveaway.totalEntries += 1;
    
    const firstEmbed = new EmbedBuilder()
      .setTitle(`🎁 ${giveaway.name}`)
      .setDescription(`Click the button to enter!\n\n⏰ Ends: <t:${Math.floor(giveaway.endTime / 1000)}:R>`)
      .setColor(0x5865F2)
      .addFields({ name: 'Entries', value: `${giveaway.totalEntries}`, inline: true })
      .addFields({ name: 'Participants', value: `${giveaway.totalEntries}`, inline: true });
    
    await interaction.update({
      embeds: [firstEmbed],
      components: [row]
    });
    
    const message = await interaction.message;
    
    for (let i = 2; i <= randomEntries; i++) {
      await new Promise(resolve => setTimeout(resolve, 150));
      giveaway.totalEntries += 1;
      
      const countEmbed = new EmbedBuilder()
        .setTitle(`🎁 ${giveaway.name}`)
        .setDescription(`Click the button to enter!\n\n⏰ Ends: <t:${Math.floor(giveaway.endTime / 1000)}:R>`)
        .setColor(0x5865F2)
        .addFields({ name: 'Entries', value: `${giveaway.totalEntries}`, inline: true })
        .addFields({ name: 'Participants', value: `${giveaway.totalEntries}`, inline: true });
      
      try {
        await message.edit({
          embeds: [countEmbed],
          components: [row]
        });
      } catch (error) {
        break;
      }
    }
    
    const confirmEmbed = new EmbedBuilder()
      .setTitle('✅ Entry Confirmed!')
      .setDescription(`Your entry for the giveaway of **${giveaway.name}** confirmed!`)
      .setColor(0x5865F2)
      .addFields({ name: 'Your Entries', value: '1', inline: true });
    
    await interaction.followUp({ 
      embeds: [confirmEmbed],
      ephemeral: true 
    });
    
  }
});

const app = express();
const PORT = 3000;

app.get('/', (req, res) => {
  res.send('Bot is running!');
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Keep-alive server running on port ${PORT}`);
});

client.login(process.env.TOKEN);
