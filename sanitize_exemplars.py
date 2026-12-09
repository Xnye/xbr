# -*- coding: utf-8 -*-
"""
sanitize_exemplars.py — 清洗 data/exemplars.json 中的自动切词与标注瑕疵

主要修正：
1. 修复「李さん，こんにちは。」把 こんにちは 误拆为 こんにち + [は] 的问题。
2. 修复「いいえ，ちがいます。森です。」把 ちがいます 误拆为 ちが + います 的问题。
3. 修复第 30/45 课把 ので（原因）误拆为「形式名词 の + 格助词 で」的问题。
4. 修复第 35 课降ったら的半截括号、帰っても的误标签（许可→让步）、続けて的误标签（可能→Ⅱ类て形）。
5. 清除 101 条「は」话题句上强行附带的「Ø が（深层主语被は吸收）」假零主语标签；
   保留真正省略主语的句子，并提炼出简明的一句话省略提示。
6. 为 simple 模式的连续多句对白补回句末「。」分隔，避免多句粘连成一串。

用法：python sanitize_exemplars.py
"""

import io
import json
import os
import re

HERE = os.path.dirname(os.path.abspath(__file__))
EXEMPLARS_PATH = os.path.join(HERE, 'data', 'exemplars.json')


def renumber_chunks(chunks):
    for idx, ch in enumerate(chunks, 1):
        ch['id'] = f'c{idx}'


LEXICAL_FALSE_SPLITS = {
    ('こんにち', 'は'),
    ('こんばん', 'は'),
    ('にぎや', 'か'),
    ('しず', 'か'),
    ('静', 'か'),
    ('たし', 'か'),
    ('確', 'か'),
    ('あたた', 'か'),
    ('暖', 'か'),
    ('やわら', 'か'),
    ('柔ら', 'か'),
    ('ゆた', 'か'),
    ('豊', 'か'),
    ('おだや', 'か'),
    ('穏や', 'か'),
    ('あざや', 'か'),
    ('鮮や', 'か'),
    ('さわや', 'か'),
    ('爽や', 'か'),
    ('こま', 'か'),
    ('細', 'か'),
    ('どう', 'も'),
    ('いか', 'が'),
    ('ちゃん', 'と'),
    ('それと', 'も'),
    ('しか', 'も'),
    ('最', 'も'),
    ('先', 'ほど'),
    ('なん', 'か'),
    ('お大事', 'に'),
    ('お元気', 'で'),
    ('おかげさま', 'で'),
    ('何', 'か'),
    ('いつ', 'か'),
    ('どこ', 'か'),
    ('だれ', 'か'),
    ('誰', 'か'),
}


def merge_particle_into_chunk_text(c):
    p = c.get('particle', '')
    if not p:
        return
    old_text = c.get('text', '')
    c['text'] = old_text + p
    if c.get('ruby_parts'):
        rp = list(c['ruby_parts'])
        rp.append({'kanji': p, 'kana': ''})
        c['ruby_parts'] = rp
    elif c.get('ruby'):
        c['ruby_parts'] = [
            {'kanji': old_text, 'kana': c['ruby']},
            {'kanji': p, 'kana': ''},
        ]
        c['ruby'] = ''
    c['particle'] = ''
    c['particle_color'] = 'none'
    c['particle_name'] = ''
    c['particle_desc'] = ''
    c['underline_color'] = 'none'


def fix_lexical_splits(ex):
    changed = 0
    chunks = ex.get('chunks', [])
    for idx, c in enumerate(chunks):
        t = c.get('text', '')
        p = c.get('particle', '')
        if not p:
            continue
        is_init_dewa = (idx == 0 and t == 'で' and p == 'は')
        if (t, p) in LEXICAL_FALSE_SPLITS or is_init_dewa:
            merge_particle_into_chunk_text(c)
            changed += 1
    return changed


def fix_mid_sentence_ka(ex):
    """把句中表并列选择（パンかお粥）或是否（かどうか）的 か 从句尾疑问绿标改为连接色标。"""
    changed = 0
    chunks = ex.get('chunks', [])
    pred_texts = {'です', 'ます', 'でした', 'ました', 'だ', 'だった', 'ません', 'ありません'}
    for idx, c in enumerate(chunks):
        if c.get('particle') == 'か' and idx < len(chunks) - 1:
            t = c.get('text', '')
            has_period = '。' in (c.get('suffix') or '') or '？' in (c.get('suffix') or '')
            if t not in pred_texts and not has_period:
                if c.get('particle_color') != 'yellow':
                    c['particle_color'] = 'yellow'
                    c['underline_color'] = 'yellow'
                    c['particle_name'] = '并列/不定助词'
                    c['particle_desc'] = '【か】连接选项表「A 或 B」，或接从句后表「是否…」。'
                    changed += 1
    return changed


def fix_konnichiwa(ex):
    if ex.get('id') != 'l1_x1_1':
        return False
    changed = False
    new_chunks = []
    for c in ex.get('chunks', []):
        if c.get('text') == 'こんにち' and c.get('particle') == 'は':
            c = dict(c)
            c['text'] = 'こんにちは'
            c['romaji'] = 'konnichiwa'
            c['particle'] = ''
            c['particle_color'] = 'none'
            c['particle_name'] = ''
            c['particle_desc'] = ''
            c['underline_color'] = 'none'
            c['ruby'] = ''
            changed = True
        new_chunks.append(c)
    if changed:
        ex['chunks'] = new_chunks
    return changed


def fix_chigaimasu(ex):
    if ex.get('id') != 'l1_c6':
        return False
    chunks = ex.get('chunks', [])
    for i in range(len(chunks) - 1):
        if chunks[i].get('text') == 'ちが' and chunks[i + 1].get('text') == 'います':
            merged = {
                'id': chunks[i]['id'],
                'text': 'ちがいます',
                'romaji': 'chigaimasu',
                'particle': '',
                'particle_color': 'none',
                'particle_name': '',
                'particle_desc': '',
                'underline_color': 'green',
                'underline_span': 'full',
                'kind': 'predicate',
                'inflection': False,
                'src_seg': 'ちがいます',
                'ruby': '',
            }
            ex['chunks'] = chunks[:i] + [merged] + chunks[i + 2:]
            renumber_chunks(ex['chunks'])
            return True
    return False


def fix_l35_bugs(ex):
    eid = ex.get('id')
    changed = False
    if eid == 'l35_b1':
        for c in ex.get('chunks', []):
            if c.get('text') == '降ったら' and c.get('gloss_main') == '下（雨':
                c['gloss_main'] = '下（雨）'
                changed = True
    elif eid == 'l35_b2':
        for c in ex.get('chunks', []):
            if c.get('text') == '帰っても':
                c['gloss_sub'] = 'て形＋も（即使…也）'
                changed = True
            elif c.get('text') == '続けて':
                c['gloss_sub'] = '动词・Ⅱ类（て形）'
                changed = True
    return changed


def fix_node_reason(ex):
    changed = False
    for c in ex.get('chunks', []):
        text = c.get('text', '')
        if text.endswith('の') and c.get('particle') == 'で' and '形式名词' in str(c.get('gloss_sub', '')):
            c['text'] = text[:-1]
            if c.get('romaji', '').endswith(' no'):
                c['romaji'] = c['romaji'][:-3]
            elif c.get('romaji', '').endswith('no'):
                c['romaji'] = c['romaji'][:-2]
            if c.get('jp_units'):
                units = list(c['jp_units'])
                if units and units[-1].get('kanji') == 'の':
                    units.pop()
                c['jp_units'] = units
            if c.get('ruby_parts'):
                rp = list(c['ruby_parts'])
                if rp and rp[-1].get('kanji') == 'の':
                    rp.pop()
                elif rp and rp[-1].get('kanji', '').endswith('の'):
                    rp[-1] = dict(rp[-1], kanji=rp[-1]['kanji'][:-1])
                c['ruby_parts'] = rp
            c['particle'] = 'ので'
            c['particle_color'] = 'cyan'
            c['underline_color'] = 'cyan'
            c['particle_name'] = '接续助词（原因）'
            c['particle_desc'] = '【ので】接在简体小句后表原因，语气比「から」更客观、委婉。'
            gm = str(c.get('gloss_main', ''))
            c['gloss_main'] = gm.replace('（名词化）', '').strip()
            c['gloss_sub'] = '原因从句'
            changed = True
    return changed


def clean_zero_subject(ex):
    z = ex.get('zero_subject')
    if not z:
        return 0
    tooltip = z.get('tooltip', '')
    if '吸收' in tooltip:
        ex['zero_subject'] = None
        return 1
    targets = z.get('targets') or []
    label = targets[0].get('label', '') if targets else ''
    if label:
        z['short_hint'] = f'句中省略了主语，结合上下文通常指「{label}」。'
    else:
        z['short_hint'] = '句中省略了主语，需结合上下文或对话场景补全。'
    return 2


def restore_simple_sentence_periods(ex):
    """为 simple 模式的连续多句对白恢复句末「。」，避免两句粘连。"""
    if not ex.get('simple'):
        return False
    raw = ex.get('sentence_raw', '')
    if raw.count('。') < 2:
        return False
    chunks = ex.get('chunks', [])
    if len(chunks) < 2:
        return False
    # 从 sentence_raw 中提取以「。」切分的前面若干分句末尾特征
    parts = [p for p in raw.split('。') if p.strip()]
    if len(parts) < 2:
        return False
    changed = False
    pos = 0
    for idx, part in enumerate(parts[:-1]):
        clean_part = re.sub(r'[，、\s　]', '', part)
        acc = ''
        while pos < len(chunks):
            ch = chunks[pos]
            acc += ch.get('text', '') + ch.get('particle', '') + ch.get('suffix', '')
            acc_clean = re.sub(r'[，、。\s　]', '', acc)
            pos += 1
            if acc_clean == clean_part:
                if not ch.get('suffix'):
                    ch['suffix'] = '。'
                    changed = True
                break
            if len(acc_clean) > len(clean_part):
                break
    return changed


def main():
    with io.open(EXEMPLARS_PATH, encoding='utf-8') as f:
        data = json.load(f)

    counts = {
        'konnichiwa': 0,
        'lexical_merged': 0,
        'mid_ka_recolored': 0,
        'chigaimasu': 0,
        'l35': 0,
        'node': 0,
        'zero_removed': 0,
        'zero_kept': 0,
        'periods_restored': 0,
    }

    for ex in data:
        if fix_konnichiwa(ex):
            counts['konnichiwa'] += 1
        counts['lexical_merged'] += fix_lexical_splits(ex)
        counts['mid_ka_recolored'] += fix_mid_sentence_ka(ex)
        if fix_chigaimasu(ex):
            counts['chigaimasu'] += 1
        if fix_l35_bugs(ex):
            counts['l35'] += 1
        if fix_node_reason(ex):
            counts['node'] += 1
        zr = clean_zero_subject(ex)
        if zr == 1:
            counts['zero_removed'] += 1
        elif zr == 2:
            counts['zero_kept'] += 1
        if restore_simple_sentence_periods(ex):
            counts['periods_restored'] += 1

    with io.open(EXEMPLARS_PATH, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, indent=2)

    print('Sanitize complete:', json.dumps(counts, ensure_ascii=False))


if __name__ == '__main__':
    main()
