import type { Attachment } from '@shared/types'
import { demoScreenshot } from './screens'

/**
 * What came with the "scaling servings" bug in the demo: the Slack thread that
 * reported it, its Linear issue, the code in question, a spec and a screenshot.
 * Written the way Scop writes real ones (see main/links), so the cards read the same.
 */

const stamp = (iso: string) => `${iso.slice(0, 16).replace('T', ' ')} UTC`

const slackThread = (at: (minutes: number) => string) => `# Slack thread in #kettle-bugs

Link: https://kettle.slack.com/archives/C04KETTLE9/p1731400000123456
Workspace: Kettle
4 messages

**Maya Okafor** · ${stamp(at(190))}

Scaling the brownie recipe from 8 to 12 servings gives me *2.25 tsp* of baking powder. Nobody owns a quarter-teaspoon times nine. Can we round to something you can actually measure?

**Jonas Weber** · ${stamp(at(182))}

Same with 1.5× on anything in teaspoons. Tablespoons look fine.

**Maya Okafor** · ${stamp(at(175))}

Screenshot from the build on my phone attached. Filed as KTL-53.

**Linear** · ${stamp(at(174))}

Created issue KTL-53
`

const linearIssue = (at: (minutes: number) => string) => `# KTL-53 Scaling servings rounds teaspoons oddly

Linear issue: https://linear.example/kettle/issue/KTL-53/scaling-servings-rounds-teaspoons-oddly

- Status: In Progress
- Priority: High
- Assignee: Maya Okafor
- Team: Kettle iOS
- Project: Recipes 3.2
- Labels: Bug
- Created: ${at(174).slice(0, 16).replace('T', ' ')} by Maya Okafor

## Description

Scaling a recipe shows amounts like 2.25 tsp. Round to the nearest measure a home cook has: ¼, ½, ¾ and whole teaspoons, and switch to tablespoons from 3 tsp up.

## Comments (1)

**Jonas Weber** · ${at(160).slice(0, 16).replace('T', ' ')}

Metric recipes are fine; this is US customary only.
`

const SCALER = `import Foundation

/// Scales an ingredient amount and rounds it to something measurable.
struct ServingScaler {
    let from: Int
    let to: Int

    func scaled(_ amount: Measurement<UnitVolume>) -> Measurement<UnitVolume> {
        let factor = Double(to) / Double(from)
        return amount * factor
    }
}
`

const SPEC = `# Rounding rules for scaled amounts

Amounts should read like a recipe, not a calculator.

## Teaspoons

- Round to the nearest quarter.
- From 3 tsp, show tablespoons.

## Cups

- Use ⅓ and ⅔ when they are closer than a quarter.
`

const LOG = `2026-11-12 09:14:02.118 Kettle[4121] scale 8 -> 12
2026-11-12 09:14:02.119 Kettle[4121] baking powder 1.5 tsp -> 2.25 tsp
2026-11-12 09:14:02.119 Kettle[4121] cocoa 0.75 cup -> 1.125 cup
`

const PDF = `%PDF-1.4
1 0 obj
<< /Type /Catalog /Pages 2 0 R >>
endobj
2 0 obj
<< /Type /Pages /Kids [] /Count 6 >>
endobj
`

function file(id: string, name: string, mime: string, text: string, at: string): Attachment {
  return { id: `demo-attachment-${id}`, name, mime, size: new TextEncoder().encode(text).length, url: `data:${mime};charset=utf-8,${encodeURIComponent(text)}`, kind: 'file', createdAt: at }
}

export function demoAttachments(ago: (minutes: number) => string): Attachment[] {
  const at = ago(170)
  return [
    file('slack', 'Slack kettle-bugs · Maya Okafor Scaling the brownie recipe from 8 to 12 servings gives me.md', 'text/markdown', slackThread(ago), at),
    file('linear', 'KTL-53 Scaling servings rounds teaspoons oddly.md', 'text/markdown', linearIssue(ago), at),
    { ...demoScreenshot('recipe', false, at), id: 'demo-attachment-shot', name: 'scaled-brownies.png', kind: 'image' },
    file('swift', 'ServingScaler.swift', 'application/octet-stream', SCALER, at),
    file('spec', 'rounding-rules.md', 'text/markdown', SPEC, at),
    { ...file('pdf', 'US customary measures.pdf', 'application/pdf', PDF, at), size: 248_300 },
    file('log', 'scale.log', 'text/plain', LOG, at),
  ]
}
