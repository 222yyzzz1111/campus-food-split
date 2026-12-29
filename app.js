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
const payerSelect = document.querySelector('#payer-select')
const amountCheck = document.querySelector('#amount-check')
const moneyIds = ['discount-input', 'packing-input', 'delivery-input', 'actual-input']
let ocrFile = null

function updateAmountCheck(total) {
  const values = moneyIds.map(id => document.getElementById(id).value)
  const [discount, packing, delivery, actual] = values.map((value, i) => value === '' && i < 3 ? 0 : parseMoney(value))
  amountCheck.dataset.state = ''
  if (!state.items.length || total === null || [discount, packing, delivery].includes(null)) {
    amountCheck.textContent = '填好商品与费用后，这里会显示账单合计。'
    return
  }
  if (discount > total) {
    amountCheck.textContent = '优惠不能超过商品原价合计。'
    amountCheck.dataset.state = 'error'
    return
  }
  const expected = total - discount + packing + delivery
  const difference = actual === null ? null : actual - expected
  amountCheck.textContent = difference === null ? `当前账单合计 ${formatMoney(expected)}，请按付款页核对实付。`
    : difference === 0 ? `账单合计与实付一致：${formatMoney(expected)}`
    : `账单合计 ${formatMoney(expected)}，实付${difference > 0 ? '多' : '少'} ${formatMoney(Math.abs(difference))}。请核对商品与费用。`
  amountCheck.dataset.state = difference === 0 ? 'ok' : difference === null ? '' : 'error'
}

function renderPayer() {
  const previous = payerSelect.value
  payerSelect.replaceChildren(makeElement('option', '', '不指定，仅列每人应付'))
  payerSelect.options[0].value = ''
  for (const person of getPeopleNames()) {
    const option = makeElement('option', '', person.name)
    option.value = person.id
    payerSelect.append(option)
  }
  payerSelect.value = [...payerSelect.options].some(option => option.value === previous) ? previous : ''
}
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
const ocrAssets = new URL('./ocr/', document.baseURI)
const originalOcr = document.querySelector('#ocr-original')
const pasteInput = document.querySelector('#ocr-paste')
const pasteButton = document.querySelector('#ocr-paste-button')
let recognizedOriginal = false
let tesseractLoadPromise = null
let workerPromise = null
let idleWorkerTimer

function releaseWorker() {
  clearTimeout(idleWorkerTimer)
  const pending = workerPromise
  workerPromise = null
  pending?.then(worker => worker.terminate()).catch(() => {})
}

function getOcrWorker() {
  clearTimeout(idleWorkerTimer)
  if (!workerPromise) {
    workerPromise = loadTesseract().then(tesseract => tesseract.createWorker('chi_sim', 1, {
      workerPath: new URL('worker.min.js', ocrAssets).href,
      workerBlobURL: false,
      corePath: ocrAssets.href,
      langPath: ocrAssets.href,
      logger: ({ status, progress }) => {
        if (!status || recognizeButton.disabled === false) return
        const percent = Number.isFinite(progress) ? ` ${Math.round(progress * 100)}%` : ''
        if (status.includes('language')) setOcrStatus(`正在准备中文识别模型（第一次较久）${percent}`)
        else if (status.includes('recogniz')) setOcrStatus(`正在本机识别${percent}`)
      }
    })).catch(error => {
      workerPromise = null
      throw error
    })
  }
  return workerPromise
}

async function prepareOcrImage(file) {
  if (originalOcr.checked) return file
  try {
    await imagePreview.decode()
    const { naturalWidth: width, naturalHeight: height } = imagePreview
    if (!width || !height) return file
    const scale = Math.min(1, 1500 / width, Math.sqrt(2300000 / (width * height)))
    if (scale === 1) return file
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(width * scale))
    canvas.height = Math.max(1, Math.round(height * scale))
    const context = canvas.getContext('2d', { alpha: false })
    if (!context) return file
    context.fillStyle = '#fff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.imageSmoothingQuality = 'high'
    context.drawImage(imagePreview, 0, 0, canvas.width, canvas.height)
    const result = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'))
    canvas.width = canvas.height = 1
    return result || file
  } catch {
    return file
  }
}

function loadTesseract() {
  if (window.Tesseract) return Promise.resolve(window.Tesseract)
  if (!tesseractLoadPromise) {
    tesseractLoadPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script')
      script.src = new URL('tesseract.min.js', ocrAssets).href
      script.async = true
      script.onload = () => {
        if (window.Tesseract) resolve(window.Tesseract)
        else reject(new Error('OCR 引擎脚本未能初始化。'))
      }
      script.onerror = () => {
        script.remove()
        reject(new Error('无法加载 OCR 引擎，请检查网络。'))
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
  renderPayer()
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
    const placeholder = makeElement('option', '', '选择认领人')
    placeholder.value = ''
    select.append(placeholder)
    for (const person of getPeopleNames()) {
      const option = makeElement('option', '', person.name)
      option.value = person.id
      option.selected = item.personId === person.id
      select.append(option)
    }
    personCell.append(select)

    const deleteCell = makeElement('td')
    const remove = makeElement('button', 'delete-item', '×')
    remove.type = 'button'
    remove.title = '删除商品'
    remove.setAttribute('aria-label', '删除商品')
    remove.dataset.removeItem = item.id
    deleteCell.append(remove)

    const cells = [nameCell, priceCell, quantityCell, personCell, deleteCell]
    ;['商品', '单价（元）', '数量', '认领人'].forEach((label, index) => { cells[index].dataset.label = label })
    row.append(...cells)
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

function itemSubtotals(items, people, requireOwner = true) {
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
    if (index === undefined && requireOwner) return null
    if (index !== undefined) totals[index] = addSafe(totals[index], lineTotal)
    total = addSafe(total, lineTotal)
  }
  return { totals, total }
}

function updateGoodsTotal() {
  syncItemsFromDom()
  const totals = itemSubtotals(state.items, state.people, false)
  goodsTotal.textContent = totals ? formatMoney(totals.total) : '检查商品金额'
  updateAmountCheck(totals?.total ?? null)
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
  const { people, original, discounts, fees, shares, costs, mode, feeMode, payer } = settlement
  document.querySelector('#shares-list').replaceChildren()
  for (const [index, person] of people.entries()) {
    const card = makeElement('div', 'share-card')
    const description = makeElement('div', 'share-person')
    description.append(makeElement('strong', '', payer?.id === person.id ? `${person.name}（已垫付）` : person.name))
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

    renderSettlement({
      people,
      original: original.totals,
      discounts,
      fees,
      payer: people.find(person => person.id === payerSelect.value),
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
    ...(settlement.payer ? [`垫付人：${settlement.payer.name}`] : []),
    ...settlement.people.map((person, index) => {
      const amount = formatMoney(settlement.shares[index])
      if (!settlement.payer) return `${person.name}：${amount}`
      if (person.id === settlement.payer.id) return `${person.name}：自付 ${amount}（已垫付）`
      return settlement.shares[index] ? `${person.name} → ${settlement.payer.name}：${amount}` : `${person.name}：无需转账`
    }),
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
  state.items.push({
    id: `item-${state.nextItem++}`,
    name: item.name || '',
    price: item.price || '',
    quantity: item.quantity || '1',
    personId: item.personId || ''
  })
  renderItems()
  markDirty()
}

function loadDemo() {
  if ((state.items.length || state.drafts.length || document.getElementById('actual-input').value) &&
      !window.confirm('示例会替换当前商品与费用，确定加载吗？')) return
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
  return text.normalize('NFKC').replace(/(\p{Script=Han})\s+(?=\p{Script=Han})/gu, '$1').replace(/\s+/g, ' ').trim()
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

// Some mobile order screens put the paid price in a right-hand column.
// Use its position to distinguish per-item prices from order totals and list prices.
function extractScreenOrderDrafts(data) {
  const width = Math.max(0, ...(data.lines || []).map(line => line.bbox?.x1 || 0))
  if (!width) return null
  const rows = (data.lines || []).map(line => ({
    text: cleanOcrText(line.text || ''),
    box: line.bbox,
    words: (line.words || []).filter(w => w.bbox && w.text).sort((a, b) => a.bbox.x0 - b.bbox.x0)
  })).filter(row => row.box && row.text).sort((a, b) => a.box.y0 - b.box.y0)
  const lowerSection = /^(?:配送费|运费|打包费|包装费|餐盒费|价格明细|总价|商品优惠|总优惠|订单合计|合计|总计|实付款)/
  const start = rows.find(row => lowerSection.test(row.text))
  const itemRows = rows.filter(row => !start || row.box.y0 < start.box.y0)
  const centerY = box => (box.y0 + box.y1) / 2
  const join = words => cleanOcrText(words.map(word => word.text).join(' '))
  function rightPrice(words) {
    if (!words.length || words[0].bbox.x0 < width * .71 ||
        words.at(-1).bbox.x1 < width * .88) return null
    const text = join(words).replace(/\s/g, '')
    // Currency marks often appear as Y, * or # in the Chinese model.
    const match = /^(?:[实祥]付|付)?[¥Yy羊#*￥]{0,2}(\d{1,5}(?:[.,]\d{1,2})?)$/.exec(text)
    if (!match) return null
    const cents = parseMoney(match[1].replace(',', '.'))
    if (!cents || cents > 10000000) return null
    return (cents / 100).toFixed(2)
  }
  function titleFrom(words) {
    const middle = words.filter(w => w.bbox.x0 >= width * .185)
    const prefix = join(words.filter(w => w.bbox.x0 < width * .185))
    if (middle.length && (/^可选\s*\d+\s*件/.test(prefix) ||
        (prefix && prefix.length <= 2 && words[0].bbox.x0 < width * .12 &&
         middle[0].bbox.x0 - words[0].bbox.x1 > width * .06))) words = middle
    const text = join(words).replace(/^[\p{P}\s]+/u, '').replace(/(?<=[\p{Script=Han}\d])\s+(?=[\p{Script=Han}\d()])/gu, '')
      .replace(/\(\s+/g, '(').replace(/\s+\)/g, ')').replace(/\s*[-–—]?\s*[x×]\s*\d+$/i, '')
    // Option lists (e.g. pieces/flavours separated by slashes) are not products.
    return isProductTitle(text) && !/[/／…]|^(?:去冰|少冰|少糖|无糖|常温|加冰)[。.]?$/.test(text) ? text : ''
  }
  const matches = []
  for (const row of itemRows) {
    const right = row.words.filter(w => w.bbox.x0 >= width * .72)
    const left = row.words.filter(w => w.bbox.x0 < width * .72)
    const price = rightPrice(right)
    if (!price) continue
    let name = titleFrom(left)
    if (!left.length) {
      // The OCR engine can report the price and title as separate lines.
      const priceHeight = Math.max(1, row.box.y1 - row.box.y0)
      const aligned = itemRows.filter(other => other !== row && other.words.length &&
        other.box.x1 < width * .74 && Math.abs(centerY(other.box) - centerY(row.box)) <= priceHeight * .42)
        .map(other => titleFrom(other.words)).filter(Boolean)
      if (aligned.length === 1) name = aligned[0]
    }
    if (name) matches.push({ name, price })
  }
  if (!matches.length || (!start && matches.length < 2)) return null
  return matches.map(({ name, price }, index) => ({
    id: `screen-draft-${Date.now()}-${index}`, name, price, selected: false
  }))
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
  ocrFile = null
  recognizedOriginal = false
  originalOcr.checked = false
  if (!file.type.startsWith('image/')) {
    setOcrStatus('请选择图片文件。', true)
    return
  }
  if (state.imageUrl) URL.revokeObjectURL(state.imageUrl)
  state.imageUrl = URL.createObjectURL(file)
  imagePreview.src = state.imageUrl
  imagePreviewWrap.classList.remove('hidden')
  setOcrStatus('图片已载入。点击“本地 OCR 识别截图”；第一次需要加载模型。也可以直接粘贴订单文字。')
})

recognizeButton.addEventListener('click', async () => {
  const file = imageInput.files?.[0]
  if (!file) {
    setOcrStatus('请先选择一张订单截图。', true)
    return
  }
  const fullResolution = originalOcr.checked
  if (ocrFile === file && (!fullResolution || recognizedOriginal)) {
    setOcrStatus('这张截图已经识别过。可手动补漏；如果字太小，也可用原图重试。')
    return
  }
  if (ocrFile === file && fullResolution && !state.drafts.length &&
      !window.confirm('若已入账，请不要重复加入同一个商品。继续用原图识别吗？')) return
  if (state.drafts.length && !window.confirm('新的识别结果将替换尚未确认的草稿，已加入的商品不受影响。继续吗？')) return
  recognizeButton.disabled = imageInput.disabled = originalOcr.disabled = pasteButton.disabled = true
  recognizeButton.textContent = '正在准备识别…'
  setOcrStatus('第一次需要加载模型；同一页面再识别会复用引擎。')
  try {
    const [worker, source] = await Promise.all([getOcrWorker(), prepareOcrImage(file)])
    const { data } = await worker.recognize(source)
    const lines = data.lines?.length ? data.lines.filter(line => line.text) : data.text.split(/\r?\n/)
    const candidates = extractScreenOrderDrafts(data) || extractOcrProductDrafts(lines)
    if (!candidates.length) {
      setOcrStatus('没找到商品和价格。可换一张只截商品区的截图、勾选原图重试，或直接粘贴订单文字。', true)
      return
    }
    state.drafts = candidates
    ocrFile = file
    recognizedOriginal = fullResolution
    renderDrafts()
    setOcrStatus(`找到 ${candidates.length} 条草稿。请核对名称、单价和数量后再入账。`)
  } catch {
    releaseWorker()
    setOcrStatus('截图识别没成功。可以重试，也可以直接粘贴订单文字或手动录入。', true)
  } finally {
    if (workerPromise) idleWorkerTimer = setTimeout(releaseWorker, 120000)
    recognizeButton.disabled = imageInput.disabled = originalOcr.disabled = pasteButton.disabled = false
    recognizeButton.textContent = '识别截图'
  }
})

pasteButton.addEventListener('click', () => {
  const candidates = extractOcrProductDrafts(pasteInput.value.slice(0, 12000).split(/\r?\n/))
  if (!candidates.length) {
    setOcrStatus('没找到商品和价格。试试每行写一个商品，例如：鸡排饭 18.50。', true)
    return
  }
  if (state.drafts.length && !window.confirm('新文字将替换尚未确认的草稿，继续吗？')) return
  state.drafts = candidates
  pasteInput.value = ''
  renderDrafts()
  setOcrStatus(`从文字整理出 ${candidates.length} 条商品草稿，不需要加载 OCR。请核对后再入账。`)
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
  renderPayer()
  markDirty()
})

peopleList.addEventListener('click', event => {
  const personId = event.target.closest('[data-remove-person]')?.dataset.removePerson
  if (!personId || state.people.length <= 1) return
  state.people = state.people.filter(person => person.id !== personId)
  for (const item of state.items) {
    if (item.personId === personId) item.personId = ''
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

payerSelect.addEventListener('change', markDirty)
document.querySelector('#calculate-button').addEventListener('click', calculate)
copyButton.addEventListener('click', copySettlement)

renderPeople()
renderItems()
renderDrafts()
setOcrStatus('截图和粘贴文字都在本机处理，不会上传。')
