'use strict';

(() => {
  const profile = $('#wf-profile'), form = $('#wf-draft'), drafts = $('#wf-drafts'), ideas = $('#wf-ideas');
  const checks = $('#wf-checks'), calendar = $('#wf-calendar'), status = $('#wf-status');
  const exportButton = $('#wf-export'), removeButton = $('#wf-remove');
  let state, selected = '', dirty = false, busy = false;
  const tell = (message) => { status.textContent = message; };
  const option = (value, label) => new Option(label, value);
  const current = () => state?.drafts.find((d) => String(d.id) === selected);
  const controls = () => {
    exportButton.disabled = busy || dirty || !selected;
    removeButton.disabled = busy || !selected;
    $('button[type="submit"]', form).disabled = busy;
  };

  function select(id) {
    selected = String(id || '');
    const row = current();
    drafts.value = selected;
    ideas.value = '';
    ['topic', 'markdown', 'planned_on'].forEach((key) => { form.elements[key].value = row?.[key] || ''; });
    Array.from(checks.querySelectorAll('input')).forEach((el, i) => { el.checked = !!(row?.checklist & (1 << i)); });
    dirty = false;
    controls();
  }

  async function load(restore = selected, keepDraft = false) {
    state = await api('/api/workflow');
    if (!profile.contains(document.activeElement)) {
      ['positioning', 'audience', 'tone'].forEach((key) => { profile.elements[key].value = state.profile[key] || ''; });
    }
    drafts.replaceChildren(option('', '新草稿'), ...state.drafts.map((d) => option(d.id, d.topic)));
    ideas.replaceChildren(option('', '选择已收藏的选题（可选）'),
      ...state.ideas.map((i) => option(i.vid, i.title || '作品 ' + i.vid)));
    if (!keepDraft) {
      checks.replaceChildren(...state.checks.map((text) => {
        const label = document.createElement('label'), box = document.createElement('input');
        box.type = 'checkbox';
        label.append(box, ' ' + text);
        return label;
      }));
      select(state.drafts.some((d) => String(d.id) === String(restore)) ? restore : '');
    } else {
      drafts.value = selected;
    }
    const scheduled = state.drafts.filter((d) => d.planned_on).sort((a, b) => a.planned_on.localeCompare(b.planned_on));
    calendar.replaceChildren(...scheduled.map((draft) => {
      const row = document.createElement('li'), button = document.createElement('button');
      button.type = 'button';
      button.className = 'link';
      button.textContent = draft.topic;
      button.onclick = () => changeDraft(draft.id);
      row.append(draft.planned_on + ' · ', button);
      return row;
    }));
    if (!scheduled.length) {
      const row = document.createElement('li');
      row.textContent = '还没有排期。保存带日期的草稿后会显示在这里。';
      calendar.append(row);
    }
  }

  function changeDraft(id) {
    if (!busy && (!dirty || window.confirm('放弃当前未保存的草稿改动？'))) select(id);
    else drafts.value = selected;
  }

  document.addEventListener('dy:tab', (e) => {
    if (e.detail === 'workflow') load(selected, dirty).catch((error) => tell(error.message));
  });
  $('#wf-new').onclick = () => changeDraft('');
  drafts.onchange = () => changeDraft(drafts.value);
  form.addEventListener('input', () => { dirty = true; controls(); });
  ideas.onchange = () => {
    const idea = state?.ideas.find((i) => i.vid === ideas.value);
    if (!idea) return;
    form.elements.topic.value = (idea.title || '作品 ' + idea.vid).replace(/[\r\n]+/g, ' ').slice(0, 200);
    if (!form.elements.markdown.value) form.elements.markdown.value = idea.note;
    dirty = true;
    controls();
  };
  profile.onsubmit = async (e) => {
    e.preventDefault();
    try {
      await api('/api/workflow/profile', Object.fromEntries(new FormData(profile)));
      tell('账号画像已保存。');
      toast('账号画像已保存');
    } catch (error) { tell(error.message); toast(error.message, 'bad'); }
  };
  const write = async (data, message) => {
    if (busy) return;
    busy = true;
    controls();
    try {
      const { id } = await api('/api/workflow/draft', data);
      await load(id || '');
      tell(message);
      toast(message);
    } catch (error) { tell(error.message); toast(error.message, 'bad'); }
    finally { busy = false; controls(); }
  };
  form.onsubmit = (e) => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(form));
    if (selected) data.id = Number(selected);
    data.checklist = Array.from(checks.querySelectorAll('input')).reduce((n, el, i) => n | (el.checked ? 1 << i : 0), 0);
    write(data, '草稿和排期已保存。');
  };
  removeButton.onclick = () => {
    if (selected && window.confirm('删除这篇草稿及其排期？')) write({ id: Number(selected), remove: true }, '草稿已删除。');
  };
  exportButton.onclick = async () => {
    try {
      const { filename, markdown } = await api('/api/workflow/export?id=' + encodeURIComponent(selected));
      const url = URL.createObjectURL(new Blob([markdown], { type: 'text/markdown;charset=utf-8' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      tell('已准备 Markdown 文件。');
    } catch (error) { tell(error.message); toast(error.message, 'bad'); }
  };
})();
