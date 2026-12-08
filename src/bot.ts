/* Бот на discord.js v14: слэш-команды модерации, автомодерация, лестница наказаний, приветствие, журнал. */
import {
  ChannelType, Client, EmbedBuilder, Events, GatewayIntentBits, InteractionContextType, PermissionFlagsBits, REST, Routes,
  SlashCommandBuilder, type ChatInputCommandInteraction, type Guild, type GuildMember, type GuildTextBasedChannel, type User,
} from 'discord.js';
import type { CaseType, Store } from './db.ts';
import type { BotBridge } from './api.ts';
import { History, checkMessage } from './core/automod.ts';
import { escalationFor, formatDuration, hierarchyError, parseDuration, renderWelcome } from './core/moderation.ts';
import { RULE_LABELS } from './core/settings.ts';

const P = PermissionFlagsBits;
const COLORS: Record<string, number> = { warn: 0xf5a524, automod: 0x8b8d94, timeout: 0xf97316, kick: 0xe5484d, ban: 0xb42318, unban: 0x3ddc97, untimeout: 0x3ddc97 };
const TYPE_LABEL: Record<string, string> = { warn: 'Предупреждение', automod: 'Автомодерация', timeout: 'Тайм-аут', untimeout: 'Тайм-аут снят', kick: 'Кик', ban: 'Бан', unban: 'Разбан' };

const user = (b: SlashCommandBuilder) => b.addUserOption((o) => o.setName('user').setDescription('Участник').setRequired(true));
const reason = (b: any, required = true) => b.addStringOption((o: any) => o.setName('reason').setDescription('Причина').setRequired(required).setMaxLength(300));
const base = (name: string, desc: string, perm: bigint) => new SlashCommandBuilder().setName(name).setDescription(desc)
  .setDefaultMemberPermissions(perm).setContexts(InteractionContextType.Guild);

export const COMMANDS = [
  reason(user(base('warn', 'Выдать предупреждение', P.ModerateMembers))),
  user(base('warnings', 'Действующие предупреждения участника', P.ModerateMembers)),
  base('unwarn', 'Отменить кейс по номеру', P.ModerateMembers).addIntegerOption((o) => o.setName('case').setDescription('Номер кейса').setRequired(true).setMinValue(1)),
  reason(user(base('timeout', 'Тайм-аут: участник не может писать', P.ModerateMembers))
    .addStringOption((o) => o.setName('duration').setDescription('10m, 2h, 1d, до 28d').setRequired(true)), false),
  user(base('untimeout', 'Снять тайм-аут', P.ModerateMembers)),
  reason(user(base('kick', 'Выгнать с сервера', P.KickMembers))),
  reason(user(base('ban', 'Забанить', P.BanMembers)))
    .addIntegerOption((o: any) => o.setName('delete_days').setDescription('Удалить сообщения за дней').setMinValue(0).setMaxValue(7)),
  base('clear', 'Удалить последние сообщения', P.ManageMessages)
    .addIntegerOption((o) => o.setName('count').setDescription('Сколько, до 100').setRequired(true).setMinValue(1).setMaxValue(100))
    .addUserOption((o) => o.setName('user').setDescription('Только этого участника')),
  base('case', 'Показать кейс', P.ModerateMembers).addIntegerOption((o) => o.setName('number').setDescription('Номер').setRequired(true).setMinValue(1)),
  base('slowmode', 'Медленный режим в канале', P.ManageChannels)
    .addIntegerOption((o) => o.setName('seconds').setDescription('0 — выключить, до 21600').setRequired(true).setMinValue(0).setMaxValue(21600)),
].map((c) => c.toJSON());

export function startBot(store: Store, token: string): BotBridge {
  const client = new Client({
    intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers, GatewayIntentBits.GuildMessages,
      GatewayIntentBits.MessageContent, GatewayIntentBits.GuildModeration],
  });
  const history = new History();
  const cooldown = new Map<string, number>(); // чтобы флуд не порождал десятки одинаковых кейсов

  async function sync(g: Guild) {
    store.upsertGuild({ id: g.id, name: g.name, icon: g.iconURL({ size: 64 }), members: g.memberCount, ownerId: g.ownerId });
    store.setMeta(g.id,
      g.channels.cache.filter((c) => c.type === ChannelType.GuildText).map((c) => ({ id: c.id, name: c.name, position: (c as any).rawPosition ?? 0 })),
      g.roles.cache.filter((r) => r.id !== g.id && !r.managed).map((r) => ({ id: r.id, name: r.name, color: r.hexColor, position: r.position })));
    await new REST().setToken(token).put(Routes.applicationGuildCommands(client.user!.id, g.id), { body: COMMANDS }).catch((e) => console.warn('Команды:', e.message));
  }

  async function log(g: Guild, c: any) {
    const id = store.settings(g.id).logChannelId;
    const ch = id ? g.channels.cache.get(id) : null;
    if (!ch?.isTextBased()) return;
    const e = new EmbedBuilder().setColor(COLORS[c.type] ?? 0x8b8d94).setTitle(`#${c.number} · ${TYPE_LABEL[c.type]}`)
      .addFields({ name: 'Участник', value: `<@${c.user_id}> (${c.user_tag})`, inline: true }, { name: 'Модератор', value: c.moderator_tag, inline: true })
      .setDescription(c.reason || 'Без причины').setTimestamp();
    if (c.duration_min) e.addFields({ name: 'Срок', value: formatDuration(c.duration_min), inline: true });
    await (ch as GuildTextBasedChannel).send({ embeds: [e] }).catch(() => {});
  }

  function record(g: Guild, type: CaseType, target: User, mod: { id: string | null; tag: string }, reason: string, extra: { rule?: string; durationMin?: number } = {}) {
    const c = store.addCase({ guildId: g.id, type, userId: target.id, userTag: target.username, moderatorId: mod.id, moderatorTag: mod.tag, reason, ...extra });
    void log(g, c);
    return c;
  }

  /** Предупреждение и, если набралось нужное число, наказание по лестнице */
  async function warn(g: Guild, member: GuildMember, mod: { id: string | null; tag: string }, why: string, rule?: string) {
    const c = record(g, 'warn', member.user, mod, why, { rule });
    const s = store.settings(g.id);
    const count = store.activeWarns(g.id, member.id, s.warnExpireDays);
    const step = escalationFor(count, s.escalation);
    let punished = '';
    if (step) {
      const auto = { id: client.user!.id, tag: 'Страж' };
      const text = `Автоматически: ${count} предупреждений`;
      try {
        if (step.action === 'timeout') { await member.timeout(step.minutes! * 60_000, text); record(g, 'timeout', member.user, auto, text, { durationMin: step.minutes }); punished = `тайм-аут ${formatDuration(step.minutes!)}`; }
        if (step.action === 'kick') { await member.kick(text); record(g, 'kick', member.user, auto, text); punished = 'кик'; }
        if (step.action === 'ban') { await g.bans.create(member.id, { reason: text }); record(g, 'ban', member.user, auto, text); punished = 'бан'; }
      } catch (e: any) { punished = `не удалось наказать: ${e.message}`; }
    }
    return { c, count, punished };
  }

  const reply = (i: ChatInputCommandInteraction, text: string, color = 0x3ddc97) =>
    i.reply({ embeds: [new EmbedBuilder().setColor(color).setDescription(text)], ephemeral: true });

  async function command(i: ChatInputCommandInteraction) {
    const g = i.guild!;
    const mod = i.member as GuildMember;
    const by = { id: mod.id, tag: mod.user.username };
    const target = i.options.getMember('user') as GuildMember | null;
    const why = i.options.getString('reason') ?? '';
    const guard = () => {
      if (!target) return 'Участник не найден на сервере';
      return hierarchyError({ moderatorId: mod.id, targetId: target.id, ownerId: g.ownerId, moderatorTop: mod.roles.highest.position,
        targetTop: target.roles.highest.position, botTop: g.members.me!.roles.highest.position, botId: client.user!.id });
    };
    switch (i.commandName) {
      case 'warn': {
        const err = guard(); if (err) return reply(i, err, 0xe5484d);
        const r = await warn(g, target!, by, why);
        return reply(i, `Кейс #${r.c.number}: предупреждение ${target} — ${why}\nДействующих: ${r.count}${r.punished ? `, наказание: ${r.punished}` : ''}`);
      }
      case 'warnings': {
        const u = i.options.getUser('user', true);
        const days = store.settings(g.id).warnExpireDays;
        const rows = store.all(`SELECT number, reason, created_at FROM cases WHERE guild_id = ? AND user_id = ? AND type = 'warn' AND active = 1
                                AND created_at >= datetime('now', ?) ORDER BY number DESC LIMIT 15`, g.id, u.id, `-${days} days`);
        return reply(i, rows.length ? rows.map((r) => `**#${r.number}** ${r.reason} · ${r.created_at.slice(0, 10)}`).join('\n') : `У ${u} нет действующих предупреждений`, 0x7cc4ff);
      }
      case 'unwarn': {
        const n = i.options.getInteger('case', true);
        return reply(i, store.revokeCase(g.id, n, by.tag) ? `Кейс #${n} отменён` : `Действующего кейса #${n} нет`);
      }
      case 'timeout': {
        const err = guard(); if (err) return reply(i, err, 0xe5484d);
        const min = parseDuration(i.options.getString('duration', true));
        if (!min) return reply(i, 'Срок вида 10m, 2h, 1d — не больше 28 дней', 0xe5484d);
        await target!.timeout(min * 60_000, why || undefined);
        const c = record(g, 'timeout', target!.user, by, why, { durationMin: min });
        return reply(i, `Кейс #${c.number}: тайм-аут ${target} на ${formatDuration(min)}`);
      }
      case 'untimeout': {
        if (!target) return reply(i, 'Участник не найден', 0xe5484d);
        await target.timeout(null);
        const c = record(g, 'untimeout', target.user, by, 'Снят командой');
        return reply(i, `Кейс #${c.number}: тайм-аут снят`);
      }
      case 'kick': {
        const err = guard(); if (err) return reply(i, err, 0xe5484d);
        await target!.kick(why);
        const c = record(g, 'kick', target!.user, by, why);
        return reply(i, `Кейс #${c.number}: ${target!.user.username} выгнан`);
      }
      case 'ban': {
        const u = i.options.getUser('user', true);
        if (target) { const err = guard(); if (err) return reply(i, err, 0xe5484d); }
        await g.bans.create(u.id, { reason: why, deleteMessageSeconds: (i.options.getInteger('delete_days') ?? 0) * 86400 });
        const c = record(g, 'ban', u, by, why);
        return reply(i, `Кейс #${c.number}: ${u.username} забанен`);
      }
      case 'clear': {
        const ch = i.channel as GuildTextBasedChannel;
        const count = i.options.getInteger('count', true);
        const only = i.options.getUser('user');
        const msgs = await ch.messages.fetch({ limit: 100 });
        const pick = [...msgs.filter((m) => !only || m.author.id === only.id).values()].slice(0, count);
        const deleted = await (ch as any).bulkDelete(pick, true);
        store.event(g.id, 'clear', only?.id ?? null, by.tag, `Удалено ${deleted.size} сообщений в #${ch.name}`);
        return reply(i, `Удалено сообщений: ${deleted.size}${deleted.size < pick.length ? ' (старше 14 дней Discord удалять не даёт)' : ''}`);
      }
      case 'case': {
        const c = store.case(g.id, i.options.getInteger('number', true));
        if (!c) return reply(i, 'Кейс не найден', 0xe5484d);
        return reply(i, `**#${c.number} · ${TYPE_LABEL[c.type]}**${c.active ? '' : ' (отменён)'}\n<@${c.user_id}> · ${c.moderator_tag}\n${c.reason || 'Без причины'}\n${c.created_at} UTC`, COLORS[c.type]);
      }
      case 'slowmode': {
        const s = i.options.getInteger('seconds', true);
        await (i.channel as any).setRateLimitPerUser(s);
        return reply(i, s ? `Медленный режим: ${s} с` : 'Медленный режим выключен');
      }
    }
  }

  client.once(Events.ClientReady, async (c) => {
    console.log(`Бот в сети: ${c.user.tag}, серверов: ${c.guilds.cache.size}`);
    for (const g of c.guilds.cache.values()) await sync(g);
  });
  client.on(Events.GuildCreate, sync);

  client.on(Events.InteractionCreate, async (i) => {
    if (!i.isChatInputCommand() || !i.inGuild()) return;
    try { await command(i); } catch (e: any) {
      console.warn('Команда', i.commandName, e.message);
      const msg = { content: `Не получилось: ${e.message}`, ephemeral: true };
      await (i.replied || i.deferred ? i.followUp(msg) : i.reply(msg)).catch(() => {});
    }
  });

  client.on(Events.MessageCreate, async (msg) => {
    if (!msg.inGuild() || msg.author.bot || !msg.member) return;
    store.bump(msg.guildId, 'messages');
    const s = store.settings(msg.guildId);
    const m = msg.member;
    if (m.permissions.has(P.ManageMessages) || m.roles.cache.some((r) => s.automod.ignoredRoles.includes(r.id))) return;
    const input = { guildId: msg.guildId, userId: m.id, channelId: msg.channelId, content: msg.content,
      mentions: msg.mentions.users.size + msg.mentions.roles.size + (msg.mentions.everyone ? 10 : 0), at: msg.createdTimestamp };
    const v = checkMessage(input, s, history.push(input));
    if (!v) return;
    await msg.delete().catch(() => {});
    const key = `${msg.guildId}:${m.id}:${v.rule}`;
    if (Date.now() - (cooldown.get(key) ?? 0) < 10_000) return; // одно нарушение — один кейс
    cooldown.set(key, Date.now());
    const label = RULE_LABELS[v.rule];
    record(msg.guild, 'automod', m.user, { id: client.user!.id, tag: 'Страж' }, v.detail, { rule: v.rule });
    const note = await msg.channel.send(`${m}, сообщение удалено: ${label.toLowerCase()}`).catch(() => null);
    setTimeout(() => note?.delete().catch(() => {}), 6000);
    if (s.automod.action === 'delete_warn') await warn(msg.guild, m, { id: client.user!.id, tag: 'Страж' }, `Автомодерация: ${label.toLowerCase()}`, v.rule);
  });

  client.on(Events.GuildMemberAdd, async (m) => {
    store.bump(m.guild.id, 'joins');
    const s = store.settings(m.guild.id).welcome;
    let detail = '';
    if (s.autoroleId) { await m.roles.add(s.autoroleId).then(() => { detail = 'автороль выдана'; }).catch(() => { detail = 'автороль не выдана: нет прав'; }); }
    store.event(m.guild.id, 'join', m.id, m.user.username, detail);
    const ch = s.enabled && s.channelId ? m.guild.channels.cache.get(s.channelId) : null;
    if (ch?.isTextBased()) {
      await (ch as GuildTextBasedChannel).send(renderWelcome(s.message, { userMention: `${m}`, name: m.displayName, server: m.guild.name, count: m.guild.memberCount })).catch(() => {});
    }
  });
  client.on(Events.GuildMemberRemove, (m) => {
    store.bump(m.guild.id, 'leaves');
    store.event(m.guild.id, 'leave', m.id, m.user?.username ?? m.id);
  });

  client.login(token).catch((e) => console.error('Discord: не удалось войти —', e.message));

  return {
    status: () => ({ online: client.isReady(), tag: client.user?.tag ?? null, ping: client.isReady() ? client.ws.ping : null, guilds: client.guilds.cache.size }),
    async lift(guildId, userId, type) {
      const g = await client.guilds.fetch(guildId);
      if (type === 'timeout') await (await g.members.fetch(userId)).timeout(null, 'Снято в админке');
      if (type === 'ban') await g.bans.remove(userId, 'Снято в админке');
    },
  };
}
