// The lessons playing on the landing page, written by hand in the same scene language the AI
// writes, so they show exactly what the app draws. `npm run landing:demos` records their narration
// and writes demos.json, which the page plays (scripts/landing-demos.ts).

import type { Look } from '../scene/schema'

export interface Demo {
  /** The question it answers, as someone would type it. */
  question: string
  /** Shown on the stage: the subject and who it is for. */
  tag: string
  look?: Look
  lines: object[]
}

export const DEMOS: Demo[] = [
  {
    question: 'What happens after I tap Buy in an online shop?',
    tag: 'Everyday · New to this',
    lines: [
      { op: 'board', title: 'One tap starts it all' },
      { op: 'el', id: 'steps', kind: 'tabs', items: ['Order', 'Pack', 'Deliver'], current: 'Order' },
      { op: 'el', id: 'phone', kind: 'illustration', art: 'phone', label: 'Your phone', color: 'blue' },
      { op: 'el', id: 'shop', kind: 'illustration', art: 'shop', label: 'The online shop', right_of: 'phone' },
      { op: 'el', id: 'card', kind: 'illustration', art: 'credit-card', label: 'Your bank', mark: 'ok', right_of: 'shop', color: 'teal' },
      { op: 'link', id: 'order', from: 'phone', to: 'shop', label: 'your order' },
      { op: 'link', id: 'pay', from: 'shop', to: 'card', label: 'can you pay?' },
      {
        op: 'beat',
        say: 'You tap Buy on your phone. That tap sends a short message, called an order, to the shop.',
        do: [{ show: ['steps', 'phone', 'shop', 'order'] }, { travel: 'o1', along: 'order', color: 'amber' }],
      },
      {
        op: 'beat',
        say: 'The shop asks your bank one question: is there enough money on this card? The bank says yes.',
        do: [{ show: ['card', 'pay'] }, { travel: 'o2', along: 'pay', color: 'amber' }],
      },

      { op: 'board', title: 'Packed in a warehouse' },
      { op: 'el', id: 'steps', kind: 'tabs', items: ['Order', 'Pack', 'Deliver'], current: 'Order' },
      { op: 'el', id: 'warehouse', kind: 'illustration', art: 'warehouse', label: 'Warehouse' },
      { op: 'el', id: 'packer', kind: 'illustration', art: 'builder', label: 'A packer', chip: 'finds it, boxes it', right_of: 'warehouse', color: 'teal' },
      {
        op: 'beat',
        say: 'Next, the order goes to a warehouse: a huge building full of shelves.',
        do: [{ tab: 'steps', to: 'Pack' }, { show: 'warehouse' }],
      },
      { op: 'beat', say: 'A packer finds your item on a shelf and puts it in a box.', do: [{ show: 'packer' }, { pulse: 'packer' }] },

      { op: 'board', title: 'On its way to you' },
      { op: 'el', id: 'steps', kind: 'tabs', items: ['Order', 'Pack', 'Deliver'], current: 'Order' },
      { op: 'el', id: 'truck', kind: 'illustration', art: 'truck', label: 'Delivery truck' },
      { op: 'el', id: 'home', kind: 'illustration', art: 'house', label: 'Your door', mark: 'ok', right_of: 'truck', color: 'green' },
      { op: 'link', id: 'road', from: 'truck', to: 'home', label: 'a day or two', dashed: true },
      {
        op: 'beat',
        say: 'Then a truck carries the box along the roads to your town.',
        do: [{ tab: 'steps', to: 'Deliver' }, { show: ['truck', 'road'] }, { travel: 'o3', along: 'road', color: 'amber' }],
      },
      {
        op: 'beat',
        say: 'One tap, and a whole chain of people and machines brings it to your door.',
        do: [{ show: 'home' }, { pulse: 'home' }],
      },
    ],
  },
  {
    question: 'How does a plant make its own food?',
    tag: 'Science · New to this',
    lines: [
      { op: 'board', title: 'A plant makes its own food' },
      { op: 'el', id: 'plant', kind: 'illustration', art: 'plant', label: 'Plant', color: 'green' },
      { op: 'el', id: 'sun', kind: 'illustration', art: 'sun', label: 'Sunlight', size: 150, left_of: 'plant', color: 'amber', accent: 'amber' },
      { op: 'el', id: 'water', kind: 'icon', icon: 'droplet', label: 'Water', size: 84, below: 'plant', color: 'sky' },
      { op: 'el', id: 'air', kind: 'icon', icon: 'wind', label: 'Air', size: 84, right_of: 'plant', color: 'white' },
      { op: 'link', id: 'l1', from: 'sun', to: 'plant' },
      { op: 'link', id: 'l2', from: 'water', to: 'plant' },
      { op: 'link', id: 'l3', from: 'air', to: 'plant' },
      { op: 'beat', say: 'A plant cannot go out and find food. It makes its own, from three simple things.', do: [{ show: 'plant' }] },
      { op: 'beat', say: 'Light from the sun,', do: [{ show: ['sun', 'l1'] }, { travel: 'p1', along: 'l1', color: 'amber' }] },
      { op: 'beat', say: 'water, pulled up from the soil through its roots,', do: [{ show: ['water', 'l2'] }, { travel: 'p2', along: 'l2', color: 'sky' }] },
      {
        op: 'beat',
        say: 'and air. More exactly, a gas in the air called carbon dioxide: the gas we breathe out.',
        do: [{ show: ['air', 'l3'] }, { travel: 'p3', along: 'l3', color: 'white' }],
      },

      { op: 'board', title: 'Light becomes food' },
      { op: 'el', id: 'plant', kind: 'illustration', art: 'plant', label: 'Plant', color: 'green' },
      { op: 'el', id: 'sugar', kind: 'illustration', art: 'jar', label: 'Sugar: its food', level: 0.08, right_of: 'plant', color: 'white', accent: 'amber' },
      { op: 'el', id: 'oxygen', kind: 'icon', icon: 'wind', label: 'Oxygen', size: 84, left_of: 'plant', color: 'sky' },
      { op: 'link', id: 'makes', from: 'plant', to: 'sugar', label: 'makes' },
      { op: 'link', id: 'out', from: 'plant', to: 'oxygen', label: 'lets out' },
      {
        op: 'beat',
        say: "In its leaves, the plant uses the sun's energy to join water and air into sugar. Sugar is its food.",
        do: [{ show: ['sugar', 'makes'] }, { fill: 'sugar', to: 0.9 }],
      },
      {
        op: 'beat',
        say: 'What is left over is oxygen. The plant lets it out, and we breathe it in.',
        do: [{ show: ['oxygen', 'out'] }, { travel: 'p4', along: 'out', color: 'sky' }],
      },
      { op: 'beat', say: 'Light, water and air go in. Food and oxygen come out. Scientists call this photosynthesis.', do: [{ pulse: 'plant' }] },
    ],
  },
  {
    question: 'Why do people say to start saving early?',
    tag: 'Money · New to this',
    look: 'marker',
    lines: [
      { op: 'board', title: 'Money that grows by itself' },
      { op: 'el', id: 'wallet', kind: 'illustration', art: 'wallet', label: 'You', chip: '$100', color: 'white' },
      { op: 'el', id: 'bank', kind: 'illustration', art: 'bank', label: 'Savings account', right_of: 'wallet', color: 'sky' },
      { op: 'el', id: 'year1', kind: 'counter', from: 100, to: 105, prefix: '$', label: 'after one year', right_of: 'bank', color: 'green' },
      { op: 'link', id: 'save', from: 'wallet', to: 'bank', label: 'save' },
      { op: 'link', id: 'grow', from: 'bank', to: 'year1', label: '+5%' },
      {
        op: 'beat',
        say: 'You put one hundred dollars into a savings account at a bank.',
        do: [{ show: ['wallet', 'bank', 'save'] }, { travel: 'm1', along: 'save', color: 'amber' }],
      },
      {
        op: 'beat',
        say: 'Every year, the bank adds a little extra for keeping your money there. Say, five percent. That extra is called interest.',
        do: [{ show: ['grow', 'year1'] }],
      },

      { op: 'board', title: 'Interest earns interest' },
      { op: 'el', id: 'growth', kind: 'chart', bars: [['Year 1', 105], ['Year 10', 163], ['Year 20', 265], ['Year 30', 432]], unit: '$', label: 'your $100, left to grow', color: 'green' },
      { op: 'el', id: 'bag', kind: 'illustration', art: 'money-bag', label: '$432', mark: 'ok', size: 150, right_of: 'growth', color: 'green' },
      {
        op: 'beat',
        say: "The next year, you earn interest on last year's interest too. So every year, it grows a little faster.",
        do: [{ show: 'growth' }],
      },
      {
        op: 'beat',
        say: 'Leave it for thirty years, and your hundred dollars becomes four hundred and thirty two. You never added a cent.',
        do: [{ show: 'bag' }, { pulse: 'bag' }],
      },
      { op: 'beat', say: 'The secret ingredient is time. Start early, and let the interest do the work.', do: [{ highlight: 'growth', color: 'amber' }] },
    ],
  },
]
