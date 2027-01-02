/**
 * Discord の本文の「#チャンネル名」を、チャンネルへのリンク（<#チャンネルID>）にする。
 * Discord は本文に「#名前」と書いてもリンクにならず、<#ID> の形で送る必要があるため、送る直前に置き換える。
 *
 * - 同じサーバーのチャンネル（Discord から取り込んだもの。ボイス・ステージも含む）だけを対象にする
 * - 大文字・小文字は区別しない。名前が重なるときは長い方を優先（#お知らせ と #お知らせ-fsif なら後者）
 * - URL の中（https://…/#foo）や単語の途中の # は変えない。半角英数字で終わる名前は、後ろに英数字が続くときは変えない（#news と #newsletter）
 * - 全角の「＃」も使える。すでに <#ID> の形のものはそのまま
 */
import type { AppState, DiscordChannel } from './types'

export interface MentionPart {
  text: string
  channel?: DiscordChannel
}

const BEFORE_BLOCK = /[\p{L}\p{N}_\-/&<#＃:.=?]/u
const ASCII_WORD = /[A-Za-z0-9_-]/

function candidates(s: AppState, serverId: string | null | undefined): DiscordChannel[] {
  if (!serverId) return []
  return s.channels
    .filter((c) => c.serverId === serverId && c.name.trim())
    .sort((a, b) => [...b.name].length - [...a.name].length)
}

/** 本文を、チャンネルへのリンクの部分とそれ以外に分ける（プレビュー用） */
export function splitChannelMentions(s: AppState, serverId: string | null | undefined, text: string): MentionPart[] {
  const list = candidates(s, serverId)
  if (!list.length || !/[#＃]/.test(text)) return [{ text }]
  const parts: MentionPart[] = []
  let plain = ''
  let i = 0
  while (i < text.length) {
    const c = text[i]
    if ((c === '#' || c === '＃') && (i === 0 || !BEFORE_BLOCK.test(text[i - 1]))) {
      const rest = text.slice(i + 1)
      const lower = rest.toLowerCase()
      const hit = list.find((ch) => {
        const name = ch.name.toLowerCase()
        if (!lower.startsWith(name)) return false
        const next = rest[ch.name.length]
        return !(next && ASCII_WORD.test(next) && ASCII_WORD.test(ch.name[ch.name.length - 1]))
      })
      if (hit) {
        if (plain) parts.push({ text: plain })
        plain = ''
        parts.push({ text: c + rest.slice(0, hit.name.length), channel: hit })
        i += 1 + hit.name.length
        continue
      }
    }
    plain += c
    i++
  }
  if (plain) parts.push({ text: plain })
  return parts
}

/** 送る本文：「#チャンネル名」を <#チャンネルID> にする（Discord の ID が無いチャンネルはそのまま） */
export function discordMentions(s: AppState, serverId: string | null | undefined, text: string): string {
  return splitChannelMentions(s, serverId, text)
    .map((p) => (p.channel?.discordId ? `<#${p.channel.discordId}>` : p.text))
    .join('')
}

/** 本文の中でリンクになるチャンネル（重なりなし・出てくる順） */
export function mentionedChannels(s: AppState, serverId: string | null | undefined, text: string): DiscordChannel[] {
  const out: DiscordChannel[] = []
  for (const p of splitChannelMentions(s, serverId, text)) if (p.channel && !out.includes(p.channel)) out.push(p.channel)
  return out
}
