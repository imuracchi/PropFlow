(() => {
  const container = document.getElementById('recruitment-cards');
  const status = document.getElementById('recruitment-status');
  if (!container || !status) return;
  const element = (tag, text, className) => {
    const node = document.createElement(tag);
    node.textContent = text;
    if (className) node.className = className;
    return node;
  };
  const range = (min, max, currency) => {
    const format = value => currency ? `${(value / 10000).toLocaleString('ja-JP')}万円` : `${value.toLocaleString('ja-JP')}㎡`;
    if (min == null && max == null) return '指定なし';
    return `${min == null ? '下限なし' : format(min)}〜${max == null ? '上限なし' : format(max)}`;
  };
  fetch('/api/trpc/propertySearch.publicList', { cache: 'no-store', credentials: 'omit' })
    .then(response => response.ok ? response.json() : Promise.reject(new Error('unavailable')))
    .then(payload => {
      const data = payload?.result?.data?.json ?? payload?.result?.data;
      if (!Array.isArray(data)) throw new Error('invalid response');
      const items = data.filter(item => Number.isSafeInteger(item.id) && item.id > 0).slice(0, 3);
      for (const item of items) {
        const card = element('article', '', 'showcase-card');
        card.append(element('span', '募集中', 'showcase-badge'));
        card.append(element('h4', item.title, 'showcase-location'));
        const details = element('div', '', 'showcase-meta');
        details.style.cssText = 'display:block;font-size:13px;line-height:1.75';
        for (const text of [
          `希望エリア：${item.areas.join('・') || 'エリア概要の記載なし'}`,
          `物件種別：${item.propertyTypes.join('・') || '売買物件'}`,
          `予算：${range(item.minPrice, item.maxPrice, true)}`,
          `希望面積：${range(item.minArea, item.maxArea, false)}`,
        ]) details.append(element('p', text));
        card.append(details);
        const link = element('a', 'ログインして物件を提案', 'btn-primary');
        link.href = `/v2/property-search?requestId=${item.id}`;
        link.style.cssText = 'margin-top:16px;display:flex;font-size:13px';
        card.append(link);
        container.append(card);
      }
      status.textContent = items.length ? '' : '現在、一般公開中の募集はありません。';
    })
    .catch(() => { status.textContent = '募集情報を取得できませんでした。時間をおいてご確認ください。'; });
})();
