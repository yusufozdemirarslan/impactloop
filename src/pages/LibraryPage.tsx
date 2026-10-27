import { useState } from 'react'
import { getGallupNotice, getItemWording, getItems, getLibrary, getMenu, getReviewQuestions, measureName } from '../lib/api'
import { Card, CardHeader, Chip, Container, Eyebrow, PageHeader, Tabs } from '../components/ui/primitives'

type Tab = 'items' | 'measures' | 'menu'

export default function LibraryPage() {
  const [tab, setTab] = useState<Tab>('items')
  const lib = getLibrary()
  return (
    <Container>
      <PageHeader
        eyebrow="Reference library"
        title="Definitions, items, and method notes"
        description="Everything ImpactLoop cites in its answers. Gallup content appears unaltered and attributed; ImpactLoop’s own explanations are labeled as such."
      />
      <Tabs
        label="Library sections"
        value={tab}
        onChange={setTab}
        options={[
          { value: 'items', label: 'Q12 items' },
          { value: 'measures', label: 'Measures and methods' },
          { value: 'menu', label: 'Menu descriptions' },
        ]}
      />
      {tab === 'items' && (
        <div className="mt-8 grid grid-cols-[minmax(0,1fr)_380px] gap-8">
          <Card>
            <ul className="divide-y divide-line">
              {getItems().map((i) => (
                <li key={i.id} className="grid grid-cols-[64px_1fr] gap-4 px-6 py-4">
                  <span className="font-serif text-[22px] text-brand-strong">{i.id}</span>
                  <div>
                    <p className="text-[15px] font-semibold text-ink">{i.name}</p>
                    <p className="text-[12px] text-muted">
                      {i.level}
                      {i.foundation ? ' · foundation item' : ''}
                      {i.id === 'Q00' ? ' · December annual survey only' : ''}
                    </p>
                    {getItemWording(i.id) && <p className="mt-1 font-serif italic text-ink-soft">&ldquo;{getItemWording(i.id)}&rdquo;</p>}
                  </div>
                </li>
              ))}
            </ul>
            <p className="border-t border-line px-6 py-3 text-[12px] text-muted">Rated from 1 (strongly disagree) to 5 (strongly agree); Q00 from 1 (extremely dissatisfied) to 5 (extremely satisfied). {getGallupNotice()}</p>
          </Card>
          <Card className="self-start p-6">
            <Eyebrow className="mb-2">Review questions</Eyebrow>
            <ol className="space-y-2 font-serif text-[17px] italic text-ink">
              {getReviewQuestions().map((q) => (
                <li key={q}>&ldquo;{q}&rdquo;</li>
              ))}
            </ol>
            <p className="mt-4 text-[13px] leading-relaxed text-ink-soft">
              Teams ask these in later reviews. The library also stores the item-specific discussion questions shown on verdicts and team results, in order and attributed.
            </p>
          </Card>
        </div>
      )}
      {tab === 'measures' && (
        <div className="mt-8 grid grid-cols-2 gap-6">
          {lib.map((e) => (
            <Card key={e.id} className="p-6" as="article">
              <div className="flex items-center justify-between gap-3">
                <Eyebrow>{e.category}</Eyebrow>
                <Chip tone="outline">{e.source}</Chip>
              </div>
              <h2 className="mt-2 font-serif text-[20px]">{e.title}</h2>
              <p className="mt-2 text-sm leading-relaxed text-ink-soft">{e.body}</p>
              <p className="mt-3 text-[11px] text-muted">Entry {e.id}</p>
            </Card>
          ))}
        </div>
      )}
      {tab === 'menu' && (
        <Card className="mt-8">
          <CardHeader eyebrow="Intervention menu" title="Five options plus Other" />
          <ul className="divide-y divide-line">
            {getMenu().map((m) => (
              <li key={m.type} className="px-6 py-4">
                <p className="text-[15px] font-semibold text-ink">{m.type}</p>
                <p className="text-sm text-ink-soft">{m.description}</p>
                <p className="mt-1 text-[13px] text-muted">
                  Definition of done: {m.definitionOfDone} · Suggested focus {measureName(m.focusItem)} · {measureName(m.outcome).toLowerCase()}
                </p>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </Container>
  )
}
