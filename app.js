const state = {
  people: [
    { id: 'person-1', name: '同学 1' },
    { id: 'person-2', name: '同学 2' },
    { id: 'person-3', name: '同学 3' }
  ],
  items: [],
  nextPerson: 4,
  nextItem: 1,
  drafts: [],
  lastSettlement: null,
  imageUrl: null
}

const peopleList = document.querySelector('#people-list')
const itemsBody = document.querySelector('#items-body')
const emptyItems = document.querySelector('#empty-items')
const goodsTotal = document.querySelector('#goods-total')
const resultPlaceholder = document.querySelector('#result-placeholder')
const resultContent = document.querySelector('#result-content')
const validationMessage = document.querySelector('#validation-message')
const copyButton = document.querySelector('#copy-button')
const imageInput = document.querySelector('#image-input')
const imagePreviewWrap = document.querySelector('#image-preview-wrap')
const imagePreview = document.querySelector('#image-preview')
const recognizeButton = document.querySelector('#recognize-button')
const ocrStatus = document.querySelector('#ocr-status')
const draftsSection = document.querySelector('#ocr-drafts-section')
const draftsList = document.querySelector('#ocr-drafts-list')
const draftCount = document.querySelector('#draft-count')
const confirmDraftsCheckbox = document.querySelector('#confirm-drafts-checkbox')
const addConfirmedDraftsButton = document.querySelector('#add-confirmed-drafts')
let tesseractLoadPromise = null

function loadTesseract() {
  if (window.Tesseract) return Promise.resolve(window.Tesseract)
  if (!tesseractLoadPromise) {
    tesseractLoadPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script')
      script.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js'
      script.async = true
      script.onload = () => {
        if (window.Tesseract) resolve(window.Tesseract)
        else reject(new Error('OCR 引擎脚本未能初始化。'))
      }
      script.onerror = () => {
        script.remove()
        reject(new Error('无法下载 OCR 引擎，请检查网络或 CDN 访问。'))
      }
      document.head.append(script)
    }).catch(error => {
      tesseractLoadPromise = null
      throw error
    })
  }
  return tesseractLoadPromise
}

function makeElement(tag, className, text) {
  const element = document.createElement(tag)
  if (className) element.className = className
  if (text !== undefined) element.textContent = text
  return element
}

function formatMoney(cents) {
  const sign = cents < 0 ? '-' : ''
  const amount = Math.abs(cents)
  return `${sign}¥${Math.floor(amount / 100)}.${String(amount % 100).padStart(2, '0')}`
}

function parseMoney(value) {
  const input = String(value).trim()
  if (!/^\d+(?:\.\d{1,2})?$/.test(input)) return null
  const [yuan, fraction = ''] = input.split('.')
  const cents = Number(yuan) * 100 + Number((fraction + '00').slice(0, 2))
  return Number.isSafeInteger(cents) && cents <= 100000000 ? cents : null
}

function addSafe(total, amount) {
  const result = total + amount
  if (!Number.isSafeInteger(result)) throw new Error('金额过大，无法安全计算。')
  return result
}

function getPeopleNames() {
  return state.people.map((person, index) => {
    const input = peopleList.querySelector(`[data-person-name="${person.id}"]`)
    return { ...person, name: (input?.value || '').trim() || `同学 ${index + 1}` }
  })
}

function markDirty() {
  state.lastSettlement = null
  resultContent.classList.add('hidden')
  resultPlaceholder.classList.remove('hidden')
  resultPlaceholder.textContent = '账单有更新，请重新核对并计算。'
  validationMessage.classList.add('hidden')
  copyButton.disabled = true
  updateGoodsTotal()
}

function renderPeople() {
  peopleList.replaceChildren()
  for (const [index, person] of state.people.entries()) {
    const card = makeElement('div', 'person-card')
    card.dataset.personId = person.id
    card.append(makeElement('span', 'person-avatar', String(index + 1)))

    const input = makeElement('input', 'person-name')
    input.type = 'text'
    input.maxLength = 24
    input.value = person.name
    input.setAttribute('aria-label', `第 ${index + 1} 位拼单成员姓名`)
    input.dataset.personName = person.id
    card.append(input)

    if (state.people.length > 1) {
      const remove = makeElement('button', 'person-remove', '×')
      remove.type = 'button'
      remove.title = `移除${person.name}`
      remove.setAttribute('aria-label', `移除${person.name}`)
      remove.dataset.removePerson = person.id
      card.append(remove)
    }
    peopleList.append(card)
  }
}

function renderItems() {
  itemsBody.replaceChildren()
  emptyItems.classList.toggle('hidden', state.items.length > 0)
  for (const item of state.items) {
    const row = makeElement('tr')
    row.dataset.itemId = item.id

    const nameCell = makeElement('td')
    const name = makeElement('input', 'item-input item-name')
    name.type = 'text'
    name.maxLength = 80
    name.placeholder = '例如：鸡排饭'
    name.value = item.name
    name.dataset.itemField = 'name'
    name.setAttribute('aria-label', '商品名称')
    nameCell.append(name)

    const priceCell = makeElement('td')
    const price = makeElement('input', 'item-input item-price')
    price.type = 'number'
    price.min = '0'
    price.max = '1000000'
    price.step = '0.01'
    price.inputMode = 'decimal'
    price.placeholder = '0.00'
    price.value = item.price
    price.dataset.itemField = 'price'
    price.setAttribute('aria-label', '商品单价（元）')
    priceCell.append(price)

    const quantityCell = makeElement('td')
    const quantity = makeElement('input', 'item-input item-quantity')
    quantity.type = 'number'
    quantity.min = '1'
    quantity.max = '10000'
    quantity.step = '1'
    quantity.value = item.quantity
    quantity.dataset.itemField = 'quantity'
    quantity.setAttribute('aria-label', '商品数量')
    quantityCell.append(quantity)

    const personCell = makeElement('td')
    const select = makeElement('select', 'item-select')
    select.dataset.itemField = 'personId'
    select.setAttribute('aria-label', `${item.name || '商品'}的认领人`)
    for (const [index, person] of getPeopleNames().entries()) {
      const option = makeElement('option', '', person.name)
      option.value = person.id
      option.selected = item.personId === person.id
      select.append(option)
      if (!item.personId && index === 0) select.value = person.id
    }
    personCell.append(select)

    const deleteCell = makeElement('td')
    const remove = makeElement('button', 'delete-item', '×')
    remove.type = 'button'
    remove.title = '删除商品'
    remove.setAttribute('aria-label', '删除商品')
    remove.dataset.removeItem = item.id
    deleteCell.append(remove)

    row.append(nameCell, priceCell, quantityCell, personCell, deleteCell)
    itemsBody.append(row)
  }
  updateGoodsTotal()
}

function syncItemsFromDom() {
  state.items = [...itemsBody.querySelectorAll('tr')].map(row => {
    const value = field => row.querySelector(`[data-item-field="${field}"]`)?.value || ''
    return {
      id: row.dataset.itemId,
      name: value('name').trim(),
      price: value('price'),
      quantity: value('quantity'),
      personId: value('personId')
    }
  })
}

function itemSubtotals(items, people) {
  const totals = people.map(() => 0)
  const peopleIndex = new Map(people.map((person, index) => [person.id, index]))
  let total = 0
  for (const item of items) {
    const price = parseMoney(item.price)
    const quantity = Number(item.quantity)
    if (price === null || !Number.isInteger(quantity) || quantity < 1 || quantity > 10000) return null
    const lineTotal = price * quantity
    if (!Number.isSafeInteger(lineTotal)) return null
    const index = peopleIndex.get(item.personId)
    if (index === undefined) return null
    totals[index] = addSafe(totals[index], lineTotal)
    total = addSafe(total, lineTotal)
  }
  return { totals, total }
}

function updateGoodsTotal() {
  syncItemsFromDom()
  const totals = itemSubtotals(state.items, state.people)
  goodsTotal.textContent = totals ? formatMoney(totals.total) : '检查商品金额'
}

function allocateEvenly(total, count) {
  if (count < 1) return []
  const each = Math.floor(total / count)
  const remainder = total % count
  return Array.from({ length: count }, (_, index) => each + (index < remainder ? 1 : 0))
}

function allocateByWeights(total, weights) {
  const weightTotal = weights.reduce((sum, weight) => sum + weight, 0)
  if (weightTotal === 0) return allocateEvenly(total, weights.length)
  const denominator = BigInt(weightTotal)
  const parts = weights.map(weight => Number(BigInt(total) * BigInt(weight) / denominator))
  const remainders = weights.map((weight, index) => ({
    index,
    remainder: BigInt(total) * BigInt(weight) % denominator
  }))
  let centsLeft = total - parts.reduce((sum, part) => sum + part, 0)
  remainders.sort((a, b) => a.remainder === b.remainder ? a.index - b.index : (a.remainder > b.remainder ? -1 : 1))
  for (let index = 0; index < centsLeft; index += 1) parts[remainders[index].index] += 1
  return parts
}

function allocateEqualCapped(total, caps) {
  const parts = caps.map(() => 0)
  let remaining = total
  let active = caps.map((cap, index) => ({ cap, index })).filter(item => item.cap > 0)

  while (remaining > 0 && active.length > 0) {
    const each = Math.floor(remaining / active.length)
    const extra = remaining % active.length
    let allocated = 0
    active.forEach((item, index) => {
      const requested = each + (index < extra ? 1 : 0)
      const amount = Math.min(requested, item.cap - parts[item.index])
      parts[item.index] += amount
      allocated += amount
    })
    if (allocated === 0) break
    remaining -= allocated
    active = active.filter(item => parts[item.index] < item.cap)
  }
  return parts
}

function readCost(input, label, required = false) {
  if (input.value.trim() === '' && !required) return 0
  const cents = parseMoney(input.value)
  if (cents === null) throw new Error(`${label}请填写不超过两位小数的非负金额。`)
  return cents
}

function setValidation(text, valid = false) {
  validationMessage.className = `mt-3 rounded-xl border px-3.5 py-3 text-sm leading-5 ${valid ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-amber-200 bg-amber-50 text-amber-900'}`
  validationMessage.textContent = text
  validationMessage.classList.remove('hidden')
}

function renderSettlement(settlement) {
  const { people, original, discounts, fees, shares, costs, mode, feeMode } = settlement
  document.querySelector('#shares-list').replaceChildren()
  for (const [index, person] of people.entries()) {
    const card = makeElement('div', 'share-card')
    const description = makeElement('div', 'share-person')
    description.append(makeElement('strong', '', person.name))
    description.append(makeElement('small', '', `商品 ${formatMoney(original[index])} · 优惠 -${formatMoney(discounts[index])} · 费用 +${formatMoney(fees[index])}`))
    card.append(description, makeElement('span', 'share-amount', formatMoney(shares[index])))
    document.querySelector('#shares-list').append(card)
  }
  document.querySelector('#summary-goods').textContent = formatMoney(costs.goods)
  document.querySelector('#summary-fees').textContent = `-${formatMoney(costs.discount)} / +${formatMoney(costs.packing)} / +${formatMoney(costs.delivery)}`
  document.querySelector('#summary-total').textContent = formatMoney(settlement.total)
  document.querySelector('#result-check').replaceChildren()
  const check = makeElement('div', 'rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-xs font-semibold leading-5 text-emerald-800')
  check.textContent = `校验通过：${formatMoney(settlement.total)} = 订单实付`
  document.querySelector('#result-check').append(check)
  resultPlaceholder.classList.add('hidden')
  resultContent.classList.remove('hidden')
  copyButton.disabled = false
  state.lastSettlement = settlement
  state.lastSettlement.mode = mode
  state.lastSettlement.feeMode = feeMode
}

function calculate() {
  try {
    syncItemsFromDom()
    const people = getPeopleNames()
    const names = new Set(people.map(person => person.name))
    if (names.size !== people.length) throw new Error('请给每位同学设置不同的姓名，方便分账。')
    if (state.items.length === 0) throw new Error('请先添加商品，或上传截图识别商品。')

    for (const [index, item] of state.items.entries()) {
      if (!item.name) throw new Error(`第 ${index + 1} 行请填写商品名称。`)
      const price = parseMoney(item.price)
      if (price === null) throw new Error(`“${item.name}”的单价无效，请填写非负金额，最多两位小数。`)
      const quantity = Number(item.quantity)
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10000) {
        throw new Error(`“${item.name}”的数量请填写 1 到 10000 的整数。`)
      }
      if (!people.some(person => person.id === item.personId)) {
        throw new Error(`请为“${item.name}”选择一位认领人。`)
      }
    }

    const original = itemSubtotals(state.items, people)
    if (!original) throw new Error('商品金额无效或总额过大，请检查每一行。')
    const discount = readCost(document.querySelector('#discount-input'), '满减优惠')
    const packing = readCost(document.querySelector('#packing-input'), '打包费')
    const delivery = readCost(document.querySelector('#delivery-input'), '配送费')
    const actual = readCost(document.querySelector('#actual-input'), '订单实际支付总价', true)
    if (discount > original.total) throw new Error('满减优惠不能超过商品原价总和。')
    const expected = original.total - discount + packing + delivery
    if (expected !== actual) {
      const difference = actual - expected
      const amount = formatMoney(Math.abs(difference))
      const direction = difference > 0 ? '实付比按费用计算的金额多' : '实付比按费用计算的金额少'
      throw new Error(`总额未对上：商品 - 优惠 + 费用 = ${formatMoney(expected)}，订单实付 ${formatMoney(actual)}；${direction} ${amount}。请检查截图和费用。`)
    }

    const discountMode = document.querySelector('input[name="discount-mode"]:checked').value
    const feeMode = document.querySelector('input[name="fee-mode"]:checked').value
    const discounts = discountMode === 'proportional'
      ? allocateByWeights(discount, original.totals)
      : allocateEqualCapped(discount, original.totals)
    const feeTotal = packing + delivery
    const fees = feeMode === 'equal'
      ? allocateEvenly(feeTotal, people.length)
      : allocateByWeights(feeTotal, original.totals)
    const shares = people.map((_, index) => original.totals[index] - discounts[index] + fees[index])
    const sum = shares.reduce((total, amount) => addSafe(total, amount), 0)

    if (sum !== actual) {
      copyButton.disabled = true
      throw new Error(`分账校验失败：个人应付合计 ${formatMoney(sum)}，订单实付 ${formatMoney(actual)}。结果已锁定，不能复制。`)
    }

    let feeParts = fees
    if (feeMode === 'proportional') {
      const packingParts = allocateByWeights(packing, original.totals)
      const deliveryParts = allocateByWeights(delivery, original.totals)
      feeParts = packingParts.map((packingPart, index) => packingPart + deliveryParts[index])
    }
    renderSettlement({
      people,
      original: original.totals,
      discounts,
      fees: feeParts,
      shares,
      costs: { goods: original.total, discount, packing, delivery },
      total: sum,
      mode: discountMode,
      feeMode
    })
    setValidation('所有人应付金额与订单实付总价精确到分一致。', true)
  } catch (error) {
    state.lastSettlement = null
    resultContent.classList.add('hidden')
    resultPlaceholder.classList.remove('hidden')
    resultPlaceholder.textContent = '请根据提示修正账单，再重新计算。'
    copyButton.disabled = true
    setValidation(error.message || '计算失败，请检查输入内容。')
  }
}

function settlementText(settlement) {
  const modeName = settlement.mode === 'proportional' ? '优惠按商品金额比例分摊' : '优惠在有商品的成员间平均分摊'
  const feeName = settlement.feeMode === 'equal' ? '打包费和配送费平摊' : '打包费和配送费按商品金额比例分摊'
  return [
    '🍜 校园拼单分账',
    ...settlement.people.map((person, index) => `${person.name}：${formatMoney(settlement.shares[index])}`),
    `订单实付：${formatMoney(settlement.total)}`,
    `分摊方式：${modeName}；${feeName}`,
    '金额已校验一致，请大家核对订单明细～'
  ].join('\n')
}

async function copySettlement() {
  if (!state.lastSettlement) return
  const text = settlementText(state.lastSettlement)
  try {
    await navigator.clipboard.writeText(text)
  } catch {
    const helper = makeElement('textarea')
    helper.value = text
    helper.style.position = 'fixed'
    helper.style.opacity = '0'
    document.body.append(helper)
    helper.select()
    const copied = document.execCommand('copy')
    helper.remove()
    if (!copied) {
      setValidation('浏览器不允许复制，请手动复制分账结果。')
      return
    }
  }
  copyButton.textContent = '已复制到剪贴板'
  window.setTimeout(() => { copyButton.textContent = '复制微信群分账文本' }, 1600)
}

function addItem(item = {}) {
  const personId = state.people[0]?.id || ''
  state.items.push({
    id: `item-${state.nextItem++}`,
    name: item.name || '',
    price: item.price || '',
    quantity: item.quantity || '1',
    personId: item.personId || personId
  })
  renderItems()
  markDirty()
}

function loadDemo() {
  state.items = [
    { id: `item-${state.nextItem++}`, name: '珍珠奶茶', price: '12.50', quantity: '1', personId: state.people[0].id },
    { id: `item-${state.nextItem++}`, name: '鸡排饭', price: '21.90', quantity: '1', personId: state.people[1 % state.people.length].id },
    { id: `item-${state.nextItem++}`, name: '小份薯条', price: '9.90', quantity: '1', personId: state.people[2 % state.people.length].id }
  ]
  document.querySelector('#discount-input').value = '6.00'
  document.querySelector('#packing-input').value = '2.00'
  document.querySelector('#delivery-input').value = '3.00'
  document.querySelector('#actual-input').value = '43.30'
  renderItems()
  markDirty()
}

function cleanOcrText(text) {
  return text.replace(/\s+/g, ' ').trim()
}

function priceToken(line) {
  const tokens = [...line.matchAll(/[¥￥]\s*\d+(?:[.,]\d{1,2})?|\d+[.,]\d{1,2}/g)]
  const match = tokens[tokens.length - 1]
  if (!match) return null
  return {
    text: match[0],
    amount: match[0].replace(/[¥￥\s]/g, '').replace(',', '.')
  }
}

const ignoredOcrText = /配送|运费|打包费|优惠|满减|折扣|合计|总计|实付|应付|总价|订单金额|商品金额|订单号|订单编号|支付|结算|下单时间|送达时间|取餐码|联系电话|收货地址|预计送达|再来一单|立即下单|返回首页|联系商家|查看详情|展开|收起|备注|规格|口味|餐具|发票|红包|优惠券|已完成|已送达/i

function isProductTitle(text) {
  const value = cleanOcrText(text)
  if (!value || ignoredOcrText.test(value)) return false
  const compact = value.replace(/[^\p{Script=Han}a-z\d]/giu, '')
  const chineseCount = (compact.match(/\p{Script=Han}/gu) || []).length
  const latinWord = /[a-z]{3,}/i.test(compact)
  return chineseCount >= 2 || latinWord
}

function cleanProductTitle(text, token) {
  return cleanOcrText(text
    .replace(/[¥￥]\s*\d+(?:[.,]\d{1,2})?|\d+[.,]\d{1,2}/g, ' ')
    .replace(/(?:[x×*]\s*|数量\s*[:：]?\s*)\d+/gi, ' ')
    .replace(/[¥￥]/g, ' ')
    .replace(/^[\s:：·•—-]+|[\s:：·•—-]+$/g, ' '))
}

function extractOcrProductDrafts(lines) {
  const records = lines
    .map(line => typeof line === 'string'
      ? { text: cleanOcrText(line), bbox: null }
      : { text: cleanOcrText(line.text || ''), bbox: line.bbox || null })
    .filter(line => line.text)
  const drafts = []

  for (let index = 0; index < records.length; index += 1) {
    const record = records[index]
    if (ignoredOcrText.test(record.text)) continue
    const token = priceToken(record.text)
    if (!token) continue
    const cents = parseMoney(token.amount)
    if (cents === null || cents === 0 || cents > 10000000) continue

    let name = cleanProductTitle(record.text, token)
    if (!isProductTitle(name)) {
      name = ''
      for (let previous = index - 1; previous >= Math.max(0, index - 3); previous -= 1) {
        const candidate = records[previous]
        if (ignoredOcrText.test(candidate.text) || priceToken(candidate.text)) break
        if (!isProductTitle(candidate.text)) continue
        if (record.bbox && candidate.bbox) {
          const gap = record.bbox.y0 - candidate.bbox.y1
          const titleHeight = Math.max(1, candidate.bbox.y1 - candidate.bbox.y0)
          const priceHeight = Math.max(1, record.bbox.y1 - record.bbox.y0)
          if (gap < -titleHeight || gap > Math.max(140, titleHeight * 8)) break
          if (titleHeight < priceHeight * 0.85) continue
        }
        name = candidate.text
        break
      }
    }

    if (!isProductTitle(name)) continue
    drafts.push({
      id: `draft-${Date.now()}-${index}-${state.drafts.length}`,
      name,
      price: (cents / 100).toFixed(2),
      selected: false
    })
  }
  return drafts
}

function renderDrafts() {
  draftsList.replaceChildren()
  draftsSection.classList.toggle('hidden', state.drafts.length === 0)
  draftCount.textContent = state.drafts.length ? `${state.drafts.length} 条草稿` : ''
  confirmDraftsCheckbox.checked = false
  addConfirmedDraftsButton.disabled = true

  for (const draft of state.drafts) {
    const row = makeElement('div', 'draft-row')
    row.dataset.draftId = draft.id
    const name = makeElement('input')
    name.type = 'text'
    name.maxLength = 80
    name.value = draft.name
    name.placeholder = '商品名称'
    name.dataset.draftField = 'name'
    name.setAttribute('aria-label', '识别草稿商品名称')
    const price = makeElement('input')
    price.type = 'number'
    price.min = '0.01'
    price.max = '1000000'
    price.step = '0.01'
    price.inputMode = 'decimal'
    price.value = draft.price
    price.dataset.draftField = 'price'
    price.setAttribute('aria-label', '识别草稿售价')
    const selectLabel = makeElement('label', 'draft-select')
    const select = makeElement('input')
    select.type = 'checkbox'
    select.checked = draft.selected
    select.dataset.draftSelected = 'true'
    select.setAttribute('aria-label', `选择草稿商品：${draft.name}`)
    selectLabel.append(select)
    row.append(name, price, selectLabel)
    draftsList.append(row)
  }
  updateDraftConfirmation()
}

function updateDraftConfirmation() {
  const selected = state.drafts.filter(draft => draft.selected)
  addConfirmedDraftsButton.disabled = !confirmDraftsCheckbox.checked ||
    selected.length === 0 ||
    selected.some(draft => !draft.name.trim() || parseMoney(draft.price) === null || parseMoney(draft.price) === 0)
}

function setOcrStatus(text, isError = false) {
  ocrStatus.textContent = text
  ocrStatus.className = `mt-3 text-xs leading-5 ${isError ? 'text-amber-700' : 'text-slate-500'}`
}

imageInput.addEventListener('change', () => {
  const file = imageInput.files?.[0]
  if (!file) return
  if (!file.type.startsWith('image/')) {
    setOcrStatus('请选择图片文件。', true)
    return
  }
  if (state.imageUrl) URL.revokeObjectURL(state.imageUrl)
  state.imageUrl = URL.createObjectURL(file)
  imagePreview.src = state.imageUrl
  imagePreviewWrap.classList.remove('hidden')
  setOcrStatus('图片已载入。点击“本地 OCR 识别截图”；首次使用会下载引擎和中文模型。')
})

recognizeButton.addEventListener('click', async () => {
  const file = imageInput.files?.[0]
  if (!file) {
    setOcrStatus('请先选择一张订单截图。', true)
    return
  }
  recognizeButton.disabled = true
  recognizeButton.textContent = '正在准备 OCR…'
  let worker = null
  try {
    const tesseract = await loadTesseract()
    worker = await tesseract.createWorker('chi_sim+eng', 1, {
      workerPath: 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/worker.min.js',
      corePath: 'https://cdn.jsdelivr.net/npm/tesseract.js-core@5.0.0',
      langPath: 'https://tessdata.projectnaptha.com/4.0.0',
      logger: progress => {
        if (!progress.status) return
        const percent = Number.isFinite(progress.progress) ? ` ${Math.round(progress.progress * 100)}%` : ''
        if (progress.status.includes('language')) {
          setOcrStatus(`正在下载简体中文 OCR 模型（首次使用会稍久）${percent}`)
        } else if (progress.status.includes('core') || progress.status.includes('worker')) {
          setOcrStatus(`正在准备本地 OCR 引擎${percent}`)
        } else if (progress.status.includes('recogniz')) {
          setOcrStatus(`正在本机识别图片文字${percent}`)
        }
      }
    })
    const { data } = await worker.recognize(file)
    const lines = data.lines?.map(line => ({ text: line.text, bbox: line.bbox })).filter(line => line.text) ||
      data.text.split(/\r?\n/)
    const candidates = extractOcrProductDrafts(lines)
    if (candidates.length === 0) {
      setOcrStatus('没有找到同时匹配商品名称和售价的条目。无关文字已忽略；请检查截图，或手动补充商品行。', true)
      return
    }
    state.drafts.push(...candidates)
    renderDrafts()
    setOcrStatus(`找到 ${candidates.length} 条“商品名称 + 售价”草稿。请核对并确认后，才会加入分账商品表。`)
  } catch (error) {
    const detail = error?.message ? `（${error.message}）` : ''
    setOcrStatus(`本地 OCR 无法启动或识别失败${detail}。请检查网络后重试，也可手动修正商品行。`, true)
  } finally {
    if (worker) {
      try {
        await worker.terminate()
      } catch (error) {
        console.error('OCR worker cleanup failed:', error)
      }
    }
    recognizeButton.disabled = false
    recognizeButton.textContent = '本地 OCR 识别截图'
  }
})

draftsList.addEventListener('input', event => {
  const row = event.target.closest('[data-draft-id]')
  const field = event.target.dataset.draftField
  if (!row || !field) return
  const draft = state.drafts.find(item => item.id === row.dataset.draftId)
  if (!draft) return
  draft[field] = event.target.value
  confirmDraftsCheckbox.checked = false
  updateDraftConfirmation()
})

draftsList.addEventListener('change', event => {
  const row = event.target.closest('[data-draft-id]')
  if (!row || !event.target.matches('[data-draft-selected]')) return
  const draft = state.drafts.find(item => item.id === row.dataset.draftId)
  if (!draft) return
  draft.selected = event.target.checked
  confirmDraftsCheckbox.checked = false
  updateDraftConfirmation()
})

confirmDraftsCheckbox.addEventListener('change', updateDraftConfirmation)

addConfirmedDraftsButton.addEventListener('click', () => {
  const selected = state.drafts.filter(draft => draft.selected)
  if (!confirmDraftsCheckbox.checked || selected.length === 0) return
  if (selected.some(draft => !draft.name.trim() || parseMoney(draft.price) === null || parseMoney(draft.price) === 0)) {
    setOcrStatus('请先修正已勾选草稿中的商品名称和售价。', true)
    return
  }
  for (const draft of selected) {
    addItem({ name: draft.name.trim(), price: (parseMoney(draft.price) / 100).toFixed(2), quantity: '1' })
  }
  const selectedIds = new Set(selected.map(draft => draft.id))
  state.drafts = state.drafts.filter(draft => !selectedIds.has(draft.id))
  renderDrafts()
  setOcrStatus(`已将 ${selected.length} 条人工核对过的商品加入认领表。现在可分配认领人和数量。`)
})

document.querySelector('#add-person-button').addEventListener('click', () => {
  if (state.people.length >= 12) {
    setValidation('最多支持 12 位拼单成员。')
    return
  }
  const person = { id: `person-${state.nextPerson++}`, name: `同学 ${state.people.length + 1}` }
  state.people.push(person)
  renderPeople()
  renderItems()
  markDirty()
})

peopleList.addEventListener('input', event => {
  const personId = event.target.dataset.personName
  if (!personId) return
  const person = state.people.find(item => item.id === personId)
  if (person) person.name = event.target.value.trim()
  for (const option of itemsBody.querySelectorAll(`option[value="${personId}"]`)) {
    option.textContent = person.name || '未命名同学'
  }
  markDirty()
})

peopleList.addEventListener('click', event => {
  const personId = event.target.closest('[data-remove-person]')?.dataset.removePerson
  if (!personId || state.people.length <= 1) return
  state.people = state.people.filter(person => person.id !== personId)
  const fallbackId = state.people[0].id
  for (const item of state.items) {
    if (item.personId === personId) item.personId = fallbackId
  }
  renderPeople()
  renderItems()
  markDirty()
})

document.querySelector('#add-item-button').addEventListener('click', () => addItem())
document.querySelector('#demo-button').addEventListener('click', loadDemo)

itemsBody.addEventListener('input', () => {
  markDirty()
})
itemsBody.addEventListener('change', () => {
  syncItemsFromDom()
  markDirty()
})
itemsBody.addEventListener('click', event => {
  const itemId = event.target.closest('[data-remove-item]')?.dataset.removeItem
  if (!itemId) return
  syncItemsFromDom()
  state.items = state.items.filter(item => item.id !== itemId)
  renderItems()
  markDirty()
})

for (const input of document.querySelectorAll('.money-field input, input[name="discount-mode"], input[name="fee-mode"]')) {
  input.addEventListener('input', markDirty)
  input.addEventListener('change', markDirty)
}

document.querySelector('#calculate-button').addEventListener('click', calculate)
copyButton.addEventListener('click', copySettlement)

renderPeople()
renderItems()
renderDrafts()
setOcrStatus('可在浏览器本地识别订单截图。首次使用需联网下载 OCR 引擎和简体中文模型，图片本身不会上传。')
