// ============================================================
// ADMIN.JS - Logic trang quản lý điểm danh
// ============================================================

// ---- Super Admin duy nhất & fallback khởi tạo ban đầu ----
const SUPER_ADMIN_EMAIL = 'chaosonkhung@gmail.com';
const DEFAULT_ADMINS = [
  'thanhsonqn98@gmail.com',
  'chaosonkhung@gmail.com'
];

let isSuperAdmin = false; // Sẽ được set sau khi đăng nhập
let allAdmins = [];

let currentMeetingId = null;
let currentDetailGroup = null;
let allMembers = [];
let editingMemberId = null;
let allMeetings = [];
let allAttendances = [];

// ---- AUTHENTICATION ----
document.getElementById('btn-admin-login').addEventListener('click', async () => {
  try {
    await auth.signInWithPopup(provider);
  } catch (e) {
    showToast('Lỗi đăng nhập: ' + e.message, 'error');
  }
});

document.getElementById('btn-logout').addEventListener('click', async () => {
  await auth.signOut();
  location.reload();
});

auth.onAuthStateChanged(async (user) => {
  if (user) {
    const userEmail = (user.email || '').toLowerCase().trim();
    isSuperAdmin = (userEmail === SUPER_ADMIN_EMAIL.toLowerCase());

    // Kiểm tra quyền Admin: Super Admin, mặc định, hoặc tồn tại trong collection 'admins'
    let hasAdminAccess = isSuperAdmin || DEFAULT_ADMINS.map(e => e.toLowerCase()).includes(userEmail);
    if (!hasAdminAccess) {
      try {
        const doc = await db.collection('admins').doc(userEmail).get();
        if (doc.exists) {
          hasAdminAccess = true;
        }
      } catch (err) {
        console.warn('Lỗi kiểm tra quyền admin:', err);
      }
    }

    if (!hasAdminAccess) {
      showToast('Bạn không có quyền admin!', 'error');
      await auth.signOut();
      return;
    }

    document.getElementById('login-screen').classList.add('hidden');
    document.getElementById('app').classList.remove('hidden');
    document.getElementById('user-avatar').src = user.photoURL || '';
    const nameEl = document.getElementById('user-name');
    nameEl.textContent = user.displayName || user.email;
    if (isSuperAdmin) {
      nameEl.innerHTML += ' <span style="background:#f59e0b;color:white;font-size:11px;padding:2px 7px;border-radius:10px;font-weight:700">👑 Super Admin</span>';
    } else {
      nameEl.innerHTML += ' <span style="background:#3b82f6;color:white;font-size:11px;padding:2px 7px;border-radius:10px;font-weight:700">🛡️ Admin</span>';
    }
    await loadAll();

  } else {
    document.getElementById('login-screen').classList.remove('hidden');
    document.getElementById('app').classList.add('hidden');
  }
});

// ---- NAV TABS ----
document.querySelectorAll('.nav-tab').forEach(tab => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('.nav-tab').forEach(t => t.classList.remove('active'));
    document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
    tab.classList.add('active');
    document.getElementById('tab-' + tab.dataset.tab).classList.add('active');
  });
});

// ---- LOAD ALL DATA ----
async function loadAll() {
  await Promise.all([loadMembers(), loadMeetings(), loadAdmins()]);
  populateMeetingFilters();

  // Tự động chọn cuộc họp gần nhất khi vào Dashboard
  if (allMeetings.length > 0 && !currentMeetingId) {
    currentMeetingId = allMeetings[0].id;
    const filterEl = document.getElementById('filter-meeting');
    if (filterEl) filterEl.value = currentMeetingId;
    await loadAttendances();
  }

  renderDashboard();
  renderMeetingsList();
  renderMembersTable();
  renderAdminsTable();
  populateSummarySelects();
}

// ---- MEMBERS ----
async function loadMembers() {
  const snap = await db.collection('members').orderBy('name').get();
  allMembers = snap.docs.map(d => ({ id: d.id, ...d.data() }));
}

function renderMembersTable(list = null) {
  const searchInput = document.getElementById('search-member-input');
  const countEl = document.getElementById('search-member-count');
  const query = searchInput ? searchInput.value.trim().toLowerCase() : '';

  let displayList = list;
  if (!displayList) {
    if (query) {
      displayList = allMembers.filter(m => {
        const name = (m.name || '').toLowerCase();
        const email = (m.email || '').toLowerCase();
        const groupCode = (m.group || '').toLowerCase();
        const groupName = m.group ? (GROUP_NAMES[m.group] || '').toLowerCase() : 'chưa có tổ';
        const role = (m.role || '').toLowerCase();
        return name.includes(query) || email.includes(query) || groupCode.includes(query) || groupName.includes(query) || role.includes(query);
      });
    } else {
      displayList = allMembers;
    }
  }

  if (countEl) {
    if (query) {
      countEl.innerHTML = `Tìm thấy <strong style="color:var(--primary)">${displayList.length}</strong> / ${allMembers.length} thành viên`;
    } else {
      countEl.textContent = `Tổng số: ${allMembers.length} thành viên`;
    }
  }

  const tbody = document.getElementById('members-tbody');
  tbody.innerHTML = '';
  displayList.forEach((m, i) => {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>${i + 1}</td>
      <td>${escapeHtml(m.name)}</td>
      <td>${escapeHtml(m.email)}</td>
      <td>${m.group ? escapeHtml(GROUP_NAMES[m.group] || m.group) : '<span style="color:#9ca3af;font-style:italic">Chưa có tổ</span>'}</td>
      <td>${escapeHtml(m.role || '--')}</td>
      <td>
        <button class="btn-edit" onclick="editMember('${m.id}')">Sửa</button>
        <button class="btn-danger" onclick="deleteMember('${m.id}')">Xóa</button>
      </td>
    `;
    tbody.appendChild(tr);
  });
  if (!displayList.length) {
    if (query) {
      tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:#6b7280;padding:32px">🔍 Không tìm thấy thành viên nào khớp với "<strong>${escapeHtml(query)}</strong>"</td></tr>`;
    } else {
      tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;color:#6b7280;padding:32px">Chưa có thành viên nào</td></tr>';
    }
  }
  updateLegacyGroupBanner();
}

function updateLegacyGroupBanner() {
  const banner = document.getElementById('legacy-group-banner');
  const textEl = document.getElementById('legacy-group-banner-text');
  if (!banner) return;
  const legacyMembers = allMembers.filter(m => m.group === 'bgh' || m.group === 'tobomon');
  if (legacyMembers.length > 0) {
    banner.classList.remove('hidden');
    if (textEl) {
      textEl.textContent = `Hiện có ${legacyMembers.length} thành viên thuộc tổ cũ (BGH / Tổ Bộ Môn).`;
    }
  } else {
    banner.classList.add('hidden');
  }
}

document.getElementById('btn-migrate-legacy-groups')?.addEventListener('click', async () => {
  const legacyMembers = allMembers.filter(m => m.group === 'bgh' || m.group === 'tobomon');
  if (!legacyMembers.length) {
    showToast('Không còn thành viên nào thuộc BGH / Tổ Bộ Môn!');
    updateLegacyGroupBanner();
    return;
  }
  if (!confirm(`Chuyển toàn bộ ${legacyMembers.length} thành viên thuộc BGH / Tổ Bộ Môn sang trạng thái "Chưa có tổ"?\n\nLịch sử điểm danh các tháng cũ vẫn được giữ nguyên. Khi điểm danh lần tới, họ chọn tổ nào hệ thống sẽ tự động gắn vào tổ đó.`)) {
    return;
  }
  const btn = document.getElementById('btn-migrate-legacy-groups');
  btn.disabled = true;
  btn.textContent = '⏳ Đang chuyển...';
  try {
    for (let i = 0; i < legacyMembers.length; i += 400) {
      const batch = db.batch();
      legacyMembers.slice(i, i + 400).forEach(m => {
        batch.update(db.collection('members').doc(m.id), { group: '' });
      });
      await batch.commit();
    }
    await loadMembers();
    renderMembersTable();
    renderDashboard();
    showToast(`✅ Đã chuyển ${legacyMembers.length} thành viên sang "Chưa có tổ"!`);
  } catch (err) {
    showToast('Lỗi khi chuyển đổi: ' + err.message, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = '🔄 Chuyển sang Chưa có tổ';
  }
});

// Lắng nghe sự kiện tìm kiếm thành viên theo thời gian thực
document.getElementById('search-member-input')?.addEventListener('input', () => {
  renderMembersTable();
});

// Add member button
document.getElementById('btn-add-member').addEventListener('click', () => {
  editingMemberId = null;
  document.getElementById('member-form-title').textContent = 'Thêm thành viên';
  document.getElementById('member-name').value = '';
  document.getElementById('member-email').value = '';
  document.getElementById('member-group').value = '';
  document.getElementById('member-role').value = '';
  document.getElementById('member-form-section').classList.remove('hidden');
  document.getElementById('member-form-section').scrollIntoView({ behavior: 'smooth' });
});

document.getElementById('btn-cancel-member').addEventListener('click', () => {
  document.getElementById('member-form-section').classList.add('hidden');
  editingMemberId = null;
});

document.getElementById('btn-save-member').addEventListener('click', async () => {
  const name = document.getElementById('member-name').value.trim();
  const email = document.getElementById('member-email').value.trim().toLowerCase();
  const group = document.getElementById('member-group').value;
  const role = document.getElementById('member-role').value.trim();

  if (!name || !email || !group) {
    showToast('Vui lòng điền đầy đủ thông tin bắt buộc', 'error');
    return;
  }
  if (!/^[^@]+@[^@]+\.[^@]+$/.test(email)) {
    showToast('Email không hợp lệ', 'error');
    return;
  }

  try {
    if (editingMemberId) {
      await db.collection('members').doc(editingMemberId).update({ name, email, group, role });
      showToast('Đã cập nhật thành viên');
    } else {
      // Check duplicate email
      const existing = allMembers.find(m => m.email === email);
      if (existing) {
        showToast('Email này đã tồn tại trong hệ thống', 'error');
        return;
      }
      await db.collection('members').add({ name, email, group, role, createdAt: firebase.firestore.FieldValue.serverTimestamp() });
      showToast('Đã thêm thành viên mới');
    }
    document.getElementById('member-form-section').classList.add('hidden');
    editingMemberId = null;
    await loadMembers();
    renderMembersTable();
  } catch (e) {
    showToast('Lỗi: ' + e.message, 'error');
  }
});

function editMember(id) {
  const m = allMembers.find(x => x.id === id);
  if (!m) return;
  editingMemberId = id;
  document.getElementById('member-form-title').textContent = 'Sửa thành viên';
  document.getElementById('member-name').value = m.name;
  document.getElementById('member-email').value = m.email;
  document.getElementById('member-group').value = m.group;
  document.getElementById('member-role').value = m.role || '';
  document.getElementById('member-form-section').classList.remove('hidden');
  document.getElementById('member-form-section').scrollIntoView({ behavior: 'smooth' });
}

async function deleteMember(id) {
  if (!confirm('Xóa thành viên này?')) return;
  await db.collection('members').doc(id).delete();
  await loadMembers();
  renderMembersTable();
  showToast('Đã xóa thành viên');
}

// ============================================================
// ---- QUẢN LÝ THÀNH VIÊN: IMPORT TIẾN TRÌNH & XOÁ TẤT CẢ ----
// ============================================================

let isImporting = false;
let lastSkippedRecords = [];
let lastImportStats = { fileName: '', total: 0, added: 0, skipped: 0 };

function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function parseGroup(raw) {
  if (!raw) return null;
  const s = raw.toString().trim();
  const lower = s.toLowerCase();

  if (['to123', 'to45', 'tovanphong'].includes(lower)) {
    return lower;
  }
  if (lower.includes('1-2-3') || lower.includes('1 2 3') || lower.includes('1, 2, 3') || lower.includes('123') || lower.includes('tổ 1')) {
    return 'to123';
  }
  if (lower.includes('4-5') || lower.includes('4 5') || lower.includes('4, 5') || lower.includes('45') || lower.includes('tổ 4')) {
    return 'to45';
  }
  if (lower.includes('văn phòng') || lower.includes('van phong') || lower.includes('vanphong')) {
    return 'tovanphong';
  }
  return null;
}

function getRowValue(row, possibleKeys) {
  if (!row) return '';
  for (const k of possibleKeys) {
    if (row[k] !== undefined && row[k] !== null && String(row[k]).trim() !== '') {
      return String(row[k]).trim();
    }
  }
  const rowKeys = Object.keys(row);
  for (const k of possibleKeys) {
    const match = rowKeys.find(rk => rk.toLowerCase().trim() === k.toLowerCase().trim());
    if (match && row[match] !== undefined && row[match] !== null && String(row[match]).trim() !== '') {
      return String(row[match]).trim();
    }
  }
  return '';
}

// Xóa tất cả thành viên
document.getElementById('btn-delete-all-members')?.addEventListener('click', async () => {
  if (!allMembers || allMembers.length === 0) {
    showToast('Danh sách thành viên hiện đang trống!', 'info');
    return;
  }

  const total = allMembers.length;
  const confirm1 = confirm(
    `⚠️ CẢNH BÁO QUAN TRỌNG!\n\nBạn có chắc chắn muốn xóa TOÀN BỘ ${total} thành viên khỏi hệ thống?\n\n- Toàn bộ danh sách thành viên sẽ bị xóa vĩnh viễn.\n- Thao tác này KHÔNG THỂ khôi phục!`
  );
  if (!confirm1) return;

  const confirm2 = confirm(`Xác nhận lần cuối: Bấm OK để bắt đầu xóa toàn bộ ${total} thành viên!`);
  if (!confirm2) return;

  const btn = document.getElementById('btn-delete-all-members');
  btn.disabled = true;
  btn.innerHTML = '⏳ Đang xóa...';

  try {
    const snap = await db.collection('members').get();
    const docs = snap.docs;
    const deleteCount = docs.length;

    // Chia thành các batch tối đa 400 docs
    for (let i = 0; i < docs.length; i += 400) {
      const batch = db.batch();
      const chunk = docs.slice(i, i + 400);
      chunk.forEach(d => batch.delete(d.ref));
      await batch.commit();
    }

    await loadMembers();
    renderMembersTable();
    if (currentMeetingId) {
      await loadAttendances();
    }
    renderDashboard();

    // Ẩn banner thông báo bỏ qua nếu có
    document.getElementById('import-skipped-banner')?.classList.add('hidden');
    lastSkippedRecords = [];

    showToast(`🗑️ Đã xóa thành công toàn bộ ${deleteCount} thành viên!`);
  } catch (err) {
    showToast('Lỗi khi xóa thành viên: ' + err.message, 'error');
  } finally {
    btn.disabled = false;
    btn.innerHTML = '🗑️ Xóa tất cả';
  }
});

// Import Excel với thanh tiến trình & phát hiện bản ghi bị bỏ qua
document.getElementById('import-excel').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;

  const importModal = document.getElementById('import-modal-overlay');
  const importTitle = document.getElementById('import-modal-title');
  const importBody = document.getElementById('import-modal-body');

  importTitle.textContent = `📥 Import Excel - ${file.name}`;
  importModal.classList.remove('hidden');

  // Giao diện khởi tạo tiến trình
  importBody.innerHTML = `
    <div class="import-progress-container">
      <div class="import-progress-header">
        <span style="font-weight:600;font-size:14px;color:var(--gray-700)">📄 ${escapeHtml(file.name)}</span>
        <span id="import-pct-text" class="import-progress-pct">0%</span>
      </div>
      <div class="import-progress-track">
        <div id="import-progress-fill" class="import-progress-fill" style="width: 0%"></div>
      </div>
      <div id="import-status-text" style="font-size:13px;color:var(--gray-600);margin-top:8px">Đang đọc dữ liệu từ file...</div>
      <div class="import-stats-row">
        <div class="import-stat-box">
          <div class="num" id="stat-import-total">0</div>
          <div class="lbl">Tổng dòng hợp lệ</div>
        </div>
        <div class="import-stat-box">
          <div class="num" id="stat-import-added" style="color:var(--success)">0</div>
          <div class="lbl">Thêm thành công</div>
        </div>
        <div class="import-stat-box">
          <div class="num" id="stat-import-skipped" style="color:var(--danger)">0</div>
          <div class="lbl">Bị bỏ qua</div>
        </div>
      </div>
    </div>
    <div id="import-stage-details" style="font-size:13px;color:var(--gray-500);text-align:center;padding:12px">
      Vui lòng không tắt trình duyệt trong quá trình nhập dữ liệu.
    </div>
  `;

  isImporting = true;

  const reader = new FileReader();
  reader.onload = async (ev) => {
    try {
      const data = ev.target.result;
      const wb = XLSX.read(data, { type: 'binary' });
      const firstSheetName = wb.SheetNames[0];
      const ws = wb.Sheets[firstSheetName];
      const rawRows = XLSX.utils.sheet_to_json(ws, { defval: '' });

      if (!rawRows || rawRows.length === 0) {
        isImporting = false;
        importBody.innerHTML = `
          <div class="import-result-alert warning">
            <span style="font-size:24px">⚠️</span>
            <div>
              <strong>File rỗng!</strong>
              <p>Không tìm thấy dữ liệu dòng nào trong file Excel được chọn.</p>
            </div>
          </div>
          <div style="display:flex;justify-content:flex-end">
            <button class="btn-primary" onclick="closeImportModal()">Đóng</button>
          </div>
        `;
        return;
      }

      // Quét & phân loại dữ liệu
      const validMembers = [];
      const skippedRecords = [];
      const seenEmailsInFile = new Set();
      const existingEmailsInDb = new Set(allMembers.map(m => (m.email || '').toLowerCase().trim()));

      rawRows.forEach((row, idx) => {
        const rowNum = idx + 2; // Dòng 1 là tiêu đề cột

        const name = getRowValue(row, ['Họ tên', 'Họ và tên', 'Họ Tên', 'name', 'Name', 'FullName', 'Tên']);
        const rawEmail = getRowValue(row, ['Email', 'email', 'E-mail', 'Mail', 'Địa chỉ email']);
        const rawGroup = getRowValue(row, ['Tổ', 'tổ', 'group', 'Group', 'Tổ chuyên môn', 'Đơn vị']);
        const role = getRowValue(row, ['Chức vụ', 'chức vụ', 'role', 'Role', 'Vị trí']);

        // Bỏ qua nếu là dòng hoàn toàn trống
        if (!name && !rawEmail && !rawGroup && !role) {
          return;
        }

        const errors = [];
        if (!name) {
          errors.push('Thiếu họ và tên');
        }

        const email = rawEmail.toLowerCase().trim();
        if (!email) {
          errors.push('Thiếu địa chỉ email');
        } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
          errors.push(`Email không đúng định dạng (${rawEmail})`);
        } else if (existingEmailsInDb.has(email)) {
          errors.push('Email đã tồn tại trong hệ thống');
        } else if (seenEmailsInFile.has(email)) {
          errors.push('Email trùng lặp với dòng khác trong file');
        }

        const groupKey = parseGroup(rawGroup);
        if (!rawGroup) {
          errors.push('Thiếu thông tin tổ');
        } else if (!groupKey) {
          errors.push(`Tổ không hợp lệ (${rawGroup})`);
        }

        if (errors.length > 0) {
          skippedRecords.push({
            rowNum,
            name: name || '--',
            email: rawEmail || '--',
            group: rawGroup || '--',
            role: role || '--',
            reason: errors.join('; ')
          });
        } else {
          seenEmailsInFile.add(email);
          validMembers.push({
            rowNum,
            name,
            email,
            group: groupKey,
            role
          });
        }
      });

      const totalRowsToProcess = validMembers.length + skippedRecords.length;

      if (totalRowsToProcess === 0) {
        isImporting = false;
        importBody.innerHTML = `
          <div class="import-result-alert warning">
            <span style="font-size:24px">⚠️</span>
            <div>
              <strong>Không tìm thấy dữ liệu!</strong>
              <p>Tất cả các dòng trong file đều trống hoặc không có thông tin để xử lý.</p>
            </div>
          </div>
          <div style="display:flex;justify-content:flex-end">
            <button class="btn-primary" onclick="closeImportModal()">Đóng</button>
          </div>
        `;
        return;
      }

      const progressFill = document.getElementById('import-progress-fill');
      const pctText = document.getElementById('import-pct-text');
      const statusText = document.getElementById('import-status-text');
      const statTotal = document.getElementById('stat-import-total');
      const statAdded = document.getElementById('stat-import-added');
      const statSkipped = document.getElementById('stat-import-skipped');

      if (statTotal) statTotal.textContent = totalRowsToProcess;
      if (statSkipped) statSkipped.textContent = skippedRecords.length;

      // Upload valid members theo từng chunk batch (mỗi chunk 20 người để thanh tiến trình chạy mượt)
      const chunkSize = 20;
      let addedCount = 0;

      for (let i = 0; i < validMembers.length; i += chunkSize) {
        const chunk = validMembers.slice(i, i + chunkSize);
        const batch = db.batch();

        chunk.forEach(m => {
          const docRef = db.collection('members').doc();
          batch.set(docRef, {
            name: m.name,
            email: m.email,
            group: m.group,
            role: m.role || '',
            createdAt: firebase.firestore.FieldValue.serverTimestamp()
          });
        });

        await batch.commit();
        addedCount += chunk.length;

        // Cập nhật tiến độ
        const currentProcessed = addedCount + skippedRecords.length;
        const currentPercent = totalRowsToProcess > 0
          ? Math.min(100, Math.round((currentProcessed / totalRowsToProcess) * 100))
          : 100;

        if (progressFill) progressFill.style.width = currentPercent + '%';
        if (pctText) pctText.textContent = currentPercent + '%';
        if (statAdded) statAdded.textContent = addedCount;
        if (statusText) statusText.textContent = `Đang lưu vào cơ sở dữ liệu: ${addedCount} / ${validMembers.length} thành viên...`;

        await new Promise(r => setTimeout(r, 40));
      }

      // Hoàn tất 100%
      if (progressFill) progressFill.style.width = '100%';
      if (pctText) pctText.textContent = '100%';

      // Tải lại dữ liệu hệ thống
      await loadMembers();
      renderMembersTable();
      if (currentMeetingId) {
        await loadAttendances();
      }
      renderDashboard();

      isImporting = false;
      lastSkippedRecords = skippedRecords;
      lastImportStats = {
        fileName: file.name,
        total: totalRowsToProcess,
        added: addedCount,
        skipped: skippedRecords.length
      };

      // Cập nhật thông báo ngoài giao diện chính
      updateSkippedBanner(skippedRecords);

      // Hiển thị màn hình kết quả chi tiết
      renderImportResultModal(lastImportStats, skippedRecords);

      if (skippedRecords.length > 0) {
        showToast(`⚠️ Import: +${addedCount} thành công, ${skippedRecords.length} bị bỏ qua!`, 'warning');
      } else {
        showToast(`✅ Đã import thành công ${addedCount} thành viên!`);
      }

    } catch (err) {
      isImporting = false;
      console.error('Lỗi import file:', err);
      showToast('Lỗi khi import file: ' + err.message, 'error');
      importBody.innerHTML = `
        <div class="import-result-alert warning">
          <span style="font-size:24px">❌</span>
          <div>
            <strong>Đã xảy ra lỗi trong quá trình xử lý:</strong>
            <p>${escapeHtml(err.message)}</p>
          </div>
        </div>
        <div style="display:flex;justify-content:flex-end">
          <button class="btn-primary" onclick="closeImportModal()">Đóng</button>
        </div>
      `;
    }
  };

  reader.readAsBinaryString(file);
  e.target.value = '';
});

// Render màn hình kết quả import chi tiết trong Modal
function renderImportResultModal(stats, skippedRecords) {
  const importBody = document.getElementById('import-modal-body');
  if (!importBody) return;

  const hasSkipped = skippedRecords && skippedRecords.length > 0;

  let bannerHtml = '';
  if (!hasSkipped) {
    bannerHtml = `
      <div class="import-result-alert success">
        <span style="font-size:26px">🎉</span>
        <div>
          <strong style="font-size:15px">Tuyệt vời! Toàn bộ dữ liệu đã được import thành công.</strong>
          <p style="margin-top:3px">Đã thêm mới đầy đủ ${stats.added} thành viên vào danh sách. Không có dòng nào bị lỗi hoặc bỏ qua.</p>
        </div>
      </div>
    `;
  } else {
    bannerHtml = `
      <div class="import-result-alert warning">
        <span style="font-size:26px">⚠️</span>
        <div>
          <strong style="font-size:15px">Thông báo: Có ${skippedRecords.length} dòng bị bỏ qua không thể import!</strong>
          <p style="margin-top:3px">Các dòng dưới đây không được import do thiếu thông tin (họ tên, email, tổ), sai định dạng email hoặc email đã tồn tại. Bạn có thể xem danh sách, tìm kiếm và tải về file Excel để bổ sung thông tin.</p>
        </div>
      </div>
    `;
  }

  let skippedSectionHtml = '';
  if (hasSkipped) {
    skippedSectionHtml = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;margin:18px 0 10px;flex-wrap:wrap">
        <div style="position:relative;flex:1;min-width:240px">
          <input type="text" id="search-skipped-input" placeholder="🔍 Tìm kiếm họ tên, email, lý do..." class="form-control" style="width:100%;padding-left:36px">
          <span style="position:absolute;left:12px;top:50%;transform:translateY(-50%);color:#9ca3af;pointer-events:none">🔍</span>
        </div>
        <button id="btn-export-skipped-excel" class="btn-secondary" style="font-weight:600;color:var(--primary);border-color:var(--primary-light)">
          📥 Tải danh sách bỏ qua (.xlsx)
        </button>
      </div>

      <div class="skipped-table-wrap">
        <table class="data-table" style="font-size:13px">
          <thead>
            <tr>
              <th style="width:40px;text-align:center">#</th>
              <th style="width:65px;text-align:center">Dòng</th>
              <th>Họ tên</th>
              <th>Email</th>
              <th>Tổ</th>
              <th>Chức vụ</th>
              <th>Lý do bỏ qua</th>
            </tr>
          </thead>
          <tbody id="skipped-tbody"></tbody>
        </table>
      </div>
      <p style="font-size:12px;color:var(--gray-500);margin-top:8px">
        💡 Gợi ý: Bấm <strong>"Tải danh sách bỏ qua (.xlsx)"</strong> để lấy file đã ghi chú rõ từng lỗi, sửa lại thông tin và import lại.
      </p>
    `;
  }

  importBody.innerHTML = `
    <div class="import-progress-container" style="margin-bottom:16px">
      <div class="import-progress-header">
        <span style="font-weight:600;font-size:14px;color:var(--gray-700)">📄 ${escapeHtml(stats.fileName)}</span>
        <span class="import-progress-pct" style="color:var(--success)">100% Hoàn tất</span>
      </div>
      <div class="import-progress-track">
        <div class="import-progress-fill" style="width: 100%; background: #10b981;"></div>
      </div>
      <div class="import-stats-row">
        <div class="import-stat-box">
          <div class="num">${stats.total}</div>
          <div class="lbl">Tổng dòng xử lý</div>
        </div>
        <div class="import-stat-box">
          <div class="num" style="color:var(--success)">+${stats.added}</div>
          <div class="lbl">Đã thêm mới</div>
        </div>
        <div class="import-stat-box">
          <div class="num" style="color:${hasSkipped ? 'var(--danger)' : 'var(--gray-500)'}">${stats.skipped}</div>
          <div class="lbl">Bị bỏ qua</div>
        </div>
      </div>
    </div>

    ${bannerHtml}
    ${skippedSectionHtml}

    <div style="display:flex;justify-content:flex-end;margin-top:20px;gap:10px">
      <button class="btn-primary" onclick="closeImportModal()">${hasSkipped ? 'Đóng' : 'Hoàn tất'}</button>
    </div>
  `;

  if (hasSkipped) {
    renderSkippedRows(skippedRecords);

    // Tìm kiếm trong danh sách bỏ qua
    const searchInput = document.getElementById('search-skipped-input');
    searchInput?.addEventListener('input', (e) => {
      const q = e.target.value.toLowerCase().trim();
      const filtered = skippedRecords.filter(r =>
        (r.name || '').toLowerCase().includes(q) ||
        (r.email || '').toLowerCase().includes(q) ||
        (r.group || '').toLowerCase().includes(q) ||
        (r.role || '').toLowerCase().includes(q) ||
        (r.reason || '').toLowerCase().includes(q) ||
        String(r.rowNum).includes(q)
      );
      renderSkippedRows(filtered);
    });

    // Nút tải danh sách bỏ qua ra file Excel
    document.getElementById('btn-export-skipped-excel')?.addEventListener('click', () => {
      exportSkippedToExcel(skippedRecords);
    });
  }
}

function renderSkippedRows(records) {
  const tbody = document.getElementById('skipped-tbody');
  if (!tbody) return;
  tbody.innerHTML = '';

  if (!records || records.length === 0) {
    tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;color:#6b7280;padding:24px">Không có dòng nào khớp với tìm kiếm</td></tr>';
    return;
  }

  records.forEach((r, idx) => {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td style="text-align:center;color:#6b7280">${idx + 1}</td>
      <td style="text-align:center;font-weight:600;color:var(--gray-700)">Dòng ${r.rowNum}</td>
      <td style="font-weight:500">${escapeHtml(r.name)}</td>
      <td style="font-family:monospace;font-size:12px;color:var(--gray-700)">${escapeHtml(r.email)}</td>
      <td>${escapeHtml(r.group)}</td>
      <td>${escapeHtml(r.role)}</td>
      <td><span class="badge-reason">${escapeHtml(r.reason)}</span></td>
    `;
    tbody.appendChild(tr);
  });
}

function exportSkippedToExcel(records) {
  if (!records || !records.length) {
    showToast('Không có bản ghi bị bỏ qua để xuất', 'info');
    return;
  }

  const rows = records.map((r, i) => ({
    'STT': i + 1,
    'Dòng trong file gốc': r.rowNum,
    'Họ tên': r.name,
    'Email': r.email,
    'Tổ': r.group,
    'Chức vụ': r.role,
    'Lý do bỏ qua': r.reason
  }));

  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Thành viên bị bỏ qua');
  const dateStr = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(wb, `thanh_vien_bo_qua_${dateStr}.xlsx`);
  showToast('Đã tải danh sách thành viên bị bỏ qua về máy!');
}

function updateSkippedBanner(skippedRecords) {
  const banner = document.getElementById('import-skipped-banner');
  const bannerText = document.getElementById('import-skipped-banner-text');
  if (!banner) return;

  if (skippedRecords && skippedRecords.length > 0) {
    banner.classList.remove('hidden');
    if (bannerText) {
      bannerText.textContent = `Đợt import vừa qua có ${skippedRecords.length} dòng bị bỏ qua không được nhập vào hệ thống.`;
    }
  } else {
    banner.classList.add('hidden');
  }
}

// Mở lại danh sách bỏ qua từ banner ngoài trang
document.getElementById('btn-reopen-skipped')?.addEventListener('click', () => {
  if (!lastSkippedRecords || !lastSkippedRecords.length) {
    showToast('Không có dữ liệu bị bỏ qua từ lần import gần nhất', 'info');
    return;
  }
  const importModal = document.getElementById('import-modal-overlay');
  const importTitle = document.getElementById('import-modal-title');
  importTitle.textContent = `📋 Danh sách thành viên bị bỏ qua (${lastImportStats.fileName || 'Import Excel'})`;
  importModal.classList.remove('hidden');
  renderImportResultModal(lastImportStats, lastSkippedRecords);
});

// Đóng banner ngoài trang
document.getElementById('btn-close-skipped-banner')?.addEventListener('click', () => {
  document.getElementById('import-skipped-banner')?.classList.add('hidden');
});

// Đóng modal import
function closeImportModal() {
  if (isImporting) {
    showToast('Đang trong quá trình nhập dữ liệu, vui lòng đợi hoàn tất!', 'warning');
    return;
  }
  document.getElementById('import-modal-overlay')?.classList.add('hidden');
}
window.closeImportModal = closeImportModal;

document.getElementById('import-modal-close')?.addEventListener('click', closeImportModal);
document.getElementById('import-modal-overlay')?.addEventListener('click', (e) => {
  if (e.target === document.getElementById('import-modal-overlay')) {
    closeImportModal();
  }
});

// Export template Excel (kèm đầy đủ các tổ mẫu để người dùng dễ nhập)
document.getElementById('btn-export-template').addEventListener('click', () => {
  const ws = XLSX.utils.aoa_to_sheet([[
    'Họ tên', 'Email', 'Tổ', 'Chức vụ'
  ], [
    'Trần Thị B', 'tran.b@gmail.com', 'Tổ 1-2-3', 'Giáo viên'
  ], [
    'Lê Văn C', 'le.c@gmail.com', 'Tổ 4-5', 'Giáo viên'
  ], [
    'Hoàng Văn E', 'hoang.e@gmail.com', 'Tổ Văn Phòng', 'Kế toán'
  ]]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Danh sách');
  XLSX.writeFile(wb, 'mau_danh_sach_giao_vien.xlsx');
});


// ---- MEETINGS ----
async function loadMeetings() {
  const snap = await db.collection('meetings').orderBy('createdAt', 'desc').get();
  allMeetings = snap.docs.map(d => ({ id: d.id, ...d.data() }));
}

function populateMeetingFilters() {
  const selects = ['filter-meeting', 'fraud-meeting-filter'];
  selects.forEach(selId => {
    const sel = document.getElementById(selId);
    const currentVal = sel.value;
    while (sel.children.length > 1) sel.removeChild(sel.lastChild);
    allMeetings.forEach(m => {
      const opt = document.createElement('option');
      opt.value = m.id;
      opt.textContent = m.name + ' (' + formatDate(m.startTime) + ')';
      sel.appendChild(opt);
    });
    sel.value = currentVal;
  });
}

document.getElementById('filter-meeting').addEventListener('change', async (e) => {
  currentMeetingId = e.target.value || null;
  currentDetailGroup = null;
  await loadAttendances();
  renderDashboard();
});

document.getElementById('btn-refresh').addEventListener('click', async () => {
  await loadAll();
  if (currentMeetingId) await loadAttendances();
  showToast('Đã cập nhật dữ liệu');
});

async function loadAttendances() {
  if (!currentMeetingId) { allAttendances = []; return; }
  const snap = await db.collection('attendances')
    .where('meetingId', '==', currentMeetingId).get();
  allAttendances = snap.docs.map(d => ({ id: d.id, ...d.data() }));
}

// ---- DASHBOARD RENDER ----
function renderDashboard() {
  const groups = ['to123', 'to45', 'tovanphong'];

  if (!currentMeetingId) {
    document.getElementById('meeting-info').classList.add('hidden');
    document.getElementById('stat-total').textContent = allMembers.length;
    document.getElementById('stat-present').textContent = '0';
    document.getElementById('stat-absent').textContent = allMembers.length;
    document.getElementById('stat-excused').textContent = '0';
    document.getElementById('stat-unexcused').textContent = '0';
    groups.forEach(g => {
      const count = allMembers.filter(m => m.group === g).length;
      document.getElementById(`g-${g}-total`).textContent = count;
      document.getElementById(`g-${g}-present`).textContent = '0';
      document.getElementById(`g-${g}-excused`).textContent = '0';
      document.getElementById(`g-${g}-unexcused`).textContent = '0';
    });
    document.getElementById('attendance-tbody').innerHTML =
      '<tr><td colspan="7" style="text-align:center;color:#6b7280;padding:32px">← Chọn cuộc họp để xem kết quả</td></tr>';
    return;
  }

  // Meeting info
  const meeting = allMeetings.find(m => m.id === currentMeetingId);
  if (meeting) {
    document.getElementById('meeting-info').classList.remove('hidden');
    document.getElementById('meeting-title').textContent = '📌 ' + meeting.name;
    document.getElementById('meeting-time').textContent = '⏰ Mở: ' + formatDateTime(meeting.startTime) + ' ➜ Hết hạn: ' + formatDateTime(meeting.endTime);
    const now = new Date();
    const start = meeting.startTime?.toDate ? meeting.startTime.toDate() : new Date(meeting.startTime);
    const expiry = meeting.endTime?.toDate ? meeting.endTime.toDate() : new Date(meeting.endTime);
    let statusBadge = '';
    if (now < start) {
      statusBadge = '<span class="badge" style="background:#fef3c7;color:#d97706">⏳ Chưa đến giờ điểm danh</span>';
    } else if (now > expiry) {
      statusBadge = '<span class="badge badge-expired">⏱ QR Hết hạn</span>';
    } else {
      statusBadge = '<span class="badge badge-active">✅ Đang mở điểm danh</span>';
    }
    document.getElementById('meeting-status').innerHTML = statusBadge;
  }

  // Valid (non-fraud) attendances
  const valid = allAttendances.filter(a => !a.isFraud);
  const presentSet = new Set(valid.filter(a => a.status === 'present').map(a => a.email));
  const excusedSet = new Set(valid.filter(a => a.status === 'excused').map(a => a.email));
  const unexcusedSet = new Set(valid.filter(a => a.status === 'unexcused').map(a => a.email));

  const totalPresent = presentSet.size;
  const totalExcused = excusedSet.size;
  const totalUnexcused = unexcusedSet.size;
  const totalAbsent = totalExcused + totalUnexcused;

  document.getElementById('stat-total').textContent = allMembers.length;
  document.getElementById('stat-present').textContent = totalPresent;
  document.getElementById('stat-absent').textContent = totalAbsent;
  document.getElementById('stat-excused').textContent = totalExcused;
  document.getElementById('stat-unexcused').textContent = totalUnexcused;

  groups.forEach(g => {
    const groupMembers = allMembers.filter(m => m.group === g);
    const groupAttendances = valid.filter(a => a.group === g);
    const gPresent = groupAttendances.filter(a => a.status === 'present').length;
    const gExcused = groupAttendances.filter(a => a.status === 'excused').length;
    const gUnexcused = groupAttendances.filter(a => a.status === 'unexcused').length;
    document.getElementById(`g-${g}-total`).textContent = groupMembers.length;
    document.getElementById(`g-${g}-present`).textContent = gPresent;
    document.getElementById(`g-${g}-excused`).textContent = gExcused;
    document.getElementById(`g-${g}-unexcused`).textContent = gUnexcused;
  });

  // Render all attendances in table
  renderAttendanceTable(valid, 'Tất cả');
}

function renderAttendanceTable(data, groupTitle) {
  document.getElementById('detail-group-title').textContent = 'Chi tiết điểm danh - ' + groupTitle;
  const tbody = document.getElementById('attendance-tbody');
  tbody.innerHTML = '';

  // Cập nhật header nếu là Super Admin
  const theadRow = document.querySelector('#attendance-table thead tr');
  if (theadRow) {
    const lastTh = theadRow.querySelector('th:last-child');
    if (isSuperAdmin && lastTh && lastTh.textContent === 'Ghi chú') {
      lastTh.textContent = 'Ghi chú';
      // Thêm cột Sửa nếu chưa có
      if (!theadRow.querySelector('.th-edit')) {
        const editTh = document.createElement('th');
        editTh.className = 'th-edit';
        editTh.textContent = '✏️ Sửa';
        theadRow.appendChild(editTh);
      }
    }
  }

  data.forEach((a, i) => {
    const tr = document.createElement('tr');
    let statusBadge = '';
    if (a.status === 'present') statusBadge = '<span class="badge badge-present">✅ Có mặt</span>';
    else if (a.status === 'excused') statusBadge = '<span class="badge badge-excused">📝 Vắng có phép</span>';
    else if (a.status === 'absent') statusBadge = '<span class="badge" style="background:#f3f4f6;color:#6b7280;border:1px dashed #d1d5db">⬜ Chưa điểm danh</span>';
    else statusBadge = '<span class="badge badge-unexcused">❌ Vắng KP</span>';

    // Người chưa điểm danh (absent) không có id thực → không có nút Sửa
    const editBtn = (isSuperAdmin && a.id)
      ? `<button class="btn-edit" onclick="editAttendance('${a.id}')" style="font-size:12px;padding:4px 10px">✏️ Sửa</button>`
      : '';

    const statusCellId = a.id ? `id="status-${a.id}"` : '';

    tr.innerHTML = `
      <td>${i + 1}</td>
      <td>${a.memberName || '--'}</td>
      <td>${GROUP_NAMES[a.group] || '--'}</td>
      <td ${statusCellId}>${statusBadge}</td>
      <td style="font-size:12px">${a.email || '--'}</td>
      <td style="font-size:12px">${a.status === 'absent' ? '<span style="color:#9ca3af;font-style:italic">--</span>' : formatDateTime(a.timestamp)}</td>
      <td>${a.note || ''}</td>
      ${isSuperAdmin ? `<td>${editBtn}</td>` : ''}
    `;
    if (a.status === 'absent') tr.style.opacity = '0.65';
    tbody.appendChild(tr);
  });
  if (!data.length) {
    tbody.innerHTML = '<tr><td colspan="8" style="text-align:center;color:#6b7280;padding:32px">Chưa có dữ liệu điểm danh</td></tr>';
  }
}

// ---- SUPER ADMIN: Sửa trạng thái điểm danh ----
async function editAttendance(attendanceId) {
  const a = allAttendances.find(x => x.id === attendanceId);
  if (!a) return;

  const modalBody = document.getElementById('modal-body');
  document.getElementById('modal-title').textContent = '✏️ Sửa điểm danh - ' + (a.memberName || '');
  modalBody.innerHTML = `
    <div style="display:flex;flex-direction:column;gap:16px">
      <div>
        <p style="font-size:13px;color:#6b7280;margin-bottom:4px">👤 Họ tên</p>
        <p style="font-weight:600">${a.memberName || '--'}</p>
      </div>
      <div>
        <p style="font-size:13px;color:#6b7280;margin-bottom:4px">📧 Email</p>
        <p style="font-size:13px">${a.email || '--'}</p>
      </div>
      <div>
        <p style="font-size:13px;color:#6b7280;margin-bottom:8px">📊 Trạng thái hiện tại</p>
        <div style="display:flex;flex-direction:column;gap:10px">
          <label style="display:flex;align-items:center;gap:10px;padding:12px;border:2px solid ${a.status==='present'?'#10b981':'#e5e7eb'};border-radius:8px;cursor:pointer">
            <input type="radio" name="edit-status" value="present" ${a.status==='present'?'checked':''} style="width:18px;height:18px;accent-color:#10b981">
            <span>✅ Có mặt</span>
          </label>
          <label style="display:flex;align-items:center;gap:10px;padding:12px;border:2px solid ${a.status==='excused'?'#f59e0b':'#e5e7eb'};border-radius:8px;cursor:pointer">
            <input type="radio" name="edit-status" value="excused" ${a.status==='excused'?'checked':''} style="width:18px;height:18px;accent-color:#f59e0b">
            <span>📝 Vắng có phép</span>
          </label>
          <label style="display:flex;align-items:center;gap:10px;padding:12px;border:2px solid ${a.status==='unexcused'?'#ef4444':'#e5e7eb'};border-radius:8px;cursor:pointer">
            <input type="radio" name="edit-status" value="unexcused" ${a.status==='unexcused'?'checked':''} style="width:18px;height:18px;accent-color:#ef4444">
            <span>❌ Vắng không phép</span>
          </label>
        </div>
      </div>
      <div>
        <p style="font-size:13px;color:#6b7280;margin-bottom:4px">📝 Ghi chú (tùy chọn)</p>
        <input type="text" id="edit-note" value="${a.note||''}" placeholder="Lý do chỉnh sửa..." class="form-control">
      </div>
      <button onclick="saveAttendanceEdit('${attendanceId}')" class="btn-primary" style="width:100%">💾 Lưu thay đổi</button>
    </div>
  `;
  document.getElementById('modal-overlay').classList.remove('hidden');
}

async function saveAttendanceEdit(attendanceId) {
  const newStatus = document.querySelector('input[name="edit-status"]:checked')?.value;
  const note = document.getElementById('edit-note')?.value.trim();
  if (!newStatus) { showToast('Vui lòng chọn trạng thái', 'error'); return; }

  try {
    await db.collection('attendances').doc(attendanceId).update({
      status: newStatus,
      note: note || '',
      editedBy: auth.currentUser?.email,
      editedAt: firebase.firestore.FieldValue.serverTimestamp()
    });

    // Cập nhật local data
    const idx = allAttendances.findIndex(x => x.id === attendanceId);
    if (idx !== -1) { allAttendances[idx].status = newStatus; allAttendances[idx].note = note; }

    document.getElementById('modal-overlay').classList.add('hidden');
    showToast('✅ Đã cập nhật trạng thái!');

    // Re-render
    renderDashboard();
  } catch (e) {
    showToast('Lỗi: ' + e.message, 'error');
  }
}


// View detail per group
document.querySelectorAll('.btn-view-detail').forEach(btn => {
  btn.addEventListener('click', () => {
    const group = btn.dataset.group;
    currentDetailGroup = group;

    // Người đã điểm danh trong tổ (không gian lận)
    const attended = allAttendances.filter(a => !a.isFraud && a.group === group);
    const attendedEmails = new Set(attended.map(a => (a.email || '').toLowerCase()));

    // Người thuộc tổ nhưng chưa điểm danh → tạo object giả status 'absent'
    const absentInGroup = allMembers
      .filter(m => m.group === group && !attendedEmails.has((m.email || '').toLowerCase()))
      .map(m => ({
        id: null,
        memberName: m.name,
        email: m.email,
        group: m.group,
        status: 'absent',
        timestamp: null,
        note: ''
      }));

    // Gộp: người đã điểm danh trước, người vắng sau
    const combined = [...attended, ...absentInGroup];
    renderAttendanceTable(combined, GROUP_NAMES[group]);
    document.querySelector('.detail-section').scrollIntoView({ behavior: 'smooth' });
  });
});


// Export Excel - điểm danh (theo tổ đang xem chi tiết, hoặc tất cả nếu chưa chọn tổ)
document.getElementById('btn-export').addEventListener('click', () => {
  const valid = allAttendances.filter(a => !a.isFraud);
  const data = currentDetailGroup ? valid.filter(a => a.group === currentDetailGroup) : valid;
  const groupLabel = currentDetailGroup ? (GROUP_NAMES[currentDetailGroup] || currentDetailGroup) : 'TatCa';
  const rows = data.map((a, i) => ({
    'STT': i + 1,
    'Họ tên': a.memberName,
    'Tổ': GROUP_NAMES[a.group] || a.group,
    'Trạng thái': a.status === 'present' ? 'Có mặt' : a.status === 'excused' ? 'Vắng có phép' : 'Vắng không phép',
    'Email': a.email,
    'Thời gian': formatDateTime(a.timestamp)
  }));
  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  const meeting = allMeetings.find(m => m.id === currentMeetingId);
  XLSX.utils.book_append_sheet(wb, ws, 'Điểm danh');
  XLSX.writeFile(wb, `diemdanh_${groupLabel}_${(meeting?.name || 'cuochop').replace(/\s/g, '_')}.xlsx`);
});

// Export Excel - danh sách vắng (theo tổ đang xem chi tiết, hoặc tất cả nếu chưa chọn tổ)
document.getElementById('btn-export-absent').addEventListener('click', () => {
  if (!currentMeetingId) {
    showToast('Vui lòng chọn cuộc họp trước!', 'error');
    return;
  }
  const meeting = allMeetings.find(m => m.id === currentMeetingId);
  const attendedEmails = new Set(
    allAttendances.filter(a => !a.isFraud).map(a => (a.email || '').toLowerCase())
  );
  // Lọc theo tổ nếu đang xem chi tiết tổ
  const memberPool = currentDetailGroup
    ? allMembers.filter(m => m.group === currentDetailGroup)
    : allMembers;
  const absentMembers = memberPool.filter(m => !attendedEmails.has((m.email || '').toLowerCase()));
  const groupLabel = currentDetailGroup ? (GROUP_NAMES[currentDetailGroup] || currentDetailGroup) : 'TatCa';

  if (!absentMembers.length) {
    showToast('Tất cả thành viên đã điểm danh!', 'success');
    return;
  }

  const rows = absentMembers.map((m, i) => ({
    'STT': i + 1,
    'Họ tên': m.name || '',
    'Email': m.email || '',
    'Tổ': m.group ? (GROUP_NAMES[m.group] || m.group) : 'Chưa có tổ',
    'Chức vụ': m.role || ''
  }));
  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Vắng mặt');
  XLSX.writeFile(wb, `vang_mat_${groupLabel}_${(meeting?.name || 'cuochop').replace(/\s/g, '_')}.xlsx`);
});

// Export Excel - điểm danh TẤT CẢ tổ (nút ở header Dashboard chính)
document.getElementById('btn-export-all').addEventListener('click', () => {
  if (!currentMeetingId) {
    showToast('Vui lòng chọn cuộc họp trước!', 'error');
    return;
  }
  const data = allAttendances.filter(a => !a.isFraud);
  const rows = data.map((a, i) => ({
    'STT': i + 1,
    'Họ tên': a.memberName,
    'Tổ': GROUP_NAMES[a.group] || a.group,
    'Trạng thái': a.status === 'present' ? 'Có mặt' : a.status === 'excused' ? 'Vắng có phép' : 'Vắng không phép',
    'Email': a.email,
    'Thời gian': formatDateTime(a.timestamp)
  }));
  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  const meeting = allMeetings.find(m => m.id === currentMeetingId);
  XLSX.utils.book_append_sheet(wb, ws, 'Điểm danh');
  XLSX.writeFile(wb, `diemdanh_TatCa_${(meeting?.name || 'cuochop').replace(/\s/g, '_')}.xlsx`);
});

// Export Excel - danh sách vắng TẤT CẢ tổ (nút ở header Dashboard chính)
document.getElementById('btn-export-absent-all').addEventListener('click', () => {
  if (!currentMeetingId) {
    showToast('Vui lòng chọn cuộc họp trước!', 'error');
    return;
  }
  const meeting = allMeetings.find(m => m.id === currentMeetingId);
  const attendedEmails = new Set(
    allAttendances.filter(a => !a.isFraud).map(a => (a.email || '').toLowerCase())
  );
  const absentMembers = allMembers.filter(m => !attendedEmails.has((m.email || '').toLowerCase()));
  if (!absentMembers.length) {
    showToast('Tất cả thành viên đã điểm danh!', 'success');
    return;
  }
  const rows = absentMembers.map((m, i) => ({
    'STT': i + 1,
    'Họ tên': m.name || '',
    'Email': m.email || '',
    'Tổ': m.group ? (GROUP_NAMES[m.group] || m.group) : 'Chưa có tổ',
    'Chức vụ': m.role || ''
  }));
  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Vắng mặt');
  XLSX.writeFile(wb, `vang_mat_TatCa_${(meeting?.name || 'cuochop').replace(/\s/g, '_')}.xlsx`);
});

// Export Excel - danh sách toàn bộ thành viên (nút ở tab Thành viên)
document.getElementById('btn-export-members').addEventListener('click', () => {
  if (!allMembers.length) {
    showToast('Chưa có thành viên nào trong hệ thống!', 'error');
    return;
  }
  const rows = allMembers.map((m, i) => ({
    'STT': i + 1,
    'Họ tên': m.name || '',
    'Email': m.email || '',
    'Tổ': m.group ? (GROUP_NAMES[m.group] || m.group) : 'Chưa có tổ',
    'Chức vụ': m.role || ''
  }));
  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Thành viên');
  const dateStr = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(wb, `danh_sach_thanh_vien_${dateStr}.xlsx`);
  showToast(`Đã xuất ${allMembers.length} thành viên!`);
});




function getAttendUrl(meetingId, token) {
  const base = window.location.href.split('?')[0].split('#')[0];
  const dir = base.substring(0, base.lastIndexOf('/') + 1);
  return `${dir}attend.html?m=${meetingId}&t=${token}`;
}

// ---- CREATE QR ----
document.getElementById('btn-create-qr').addEventListener('click', async () => {
  const name = document.getElementById('meeting-name').value.trim();
  const start = document.getElementById('meeting-start').value;
  const end = document.getElementById('meeting-end').value;
  if (!name || !start || !end) {
    showToast('Vui lòng điền đầy đủ thông tin', 'error');
    return;
  }
  if (new Date(end) <= new Date(start)) {
    showToast('Thời gian kết thúc phải sau thời gian bắt đầu', 'error');
    return;
  }
  const note = document.getElementById('meeting-note').value.trim();
  const token = generateToken();
  try {
    const ref = await db.collection('meetings').add({
      name,
      token,
      startTime: new Date(start),
      endTime: new Date(end),
      note,
      createdAt: firebase.firestore.FieldValue.serverTimestamp()
    });
    const meetingId = ref.id;
    const url = getAttendUrl(meetingId, token);
    // Render QR
    document.getElementById('qr-code-display').innerHTML = '';
    new QRCode(document.getElementById('qr-code-display'), {
      text: url, width: 220, height: 220,
      colorDark: '#4f46e5', colorLight: '#ffffff',
      correctLevel: QRCode.CorrectLevel.H
    });
    document.getElementById('qr-meeting-name').textContent = '📋 ' + name;
    document.getElementById('qr-time-info').textContent = '⏳ Mở điểm danh: ' + new Date(start).toLocaleString('vi-VN');
    document.getElementById('qr-expire-info').textContent = '⚠️ Hết hạn QR: ' + new Date(end).toLocaleString('vi-VN');
    document.getElementById('qr-result').classList.remove('hidden');
    // Store current meeting id for download
    document.getElementById('btn-download-qr').dataset.meetingId = meetingId;
    document.getElementById('btn-copy-link').dataset.url = url;
    showToast('Đã tạo QR thành công!');
    await loadMeetings();
    renderMeetingsList();
    populateMeetingFilters();
  } catch (e) {
    showToast('Lỗi: ' + e.message, 'error');
  }
});

document.getElementById('btn-download-qr').addEventListener('click', () => {
  const qrImg = document.querySelector('#qr-code-display img');
  if (!qrImg) return;
  // Create canvas for download with title
  const canvas = document.createElement('canvas');
  const meeting = allMeetings.find(m => m.id === document.getElementById('btn-download-qr').dataset.meetingId);
  canvas.width = 300; canvas.height = 380;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 300, 380);
  ctx.fillStyle = '#4f46e5';
  ctx.fillRect(0, 0, 300, 50);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 14px Arial';
  ctx.textAlign = 'center';
  ctx.fillText('QR ĐIỂM DANH', 150, 22);
  ctx.font = '12px Arial';
  ctx.fillText(meeting?.name || '', 150, 40);
  const img = new Image();
  img.src = qrImg.src;
  img.onload = () => {
    ctx.drawImage(img, 40, 60, 220, 220);
    ctx.fillStyle = '#374151';
    ctx.font = '11px Arial';
    ctx.fillStyle = '#ef4444';
    ctx.fillText('Hết hiệu lực: ' + (meeting ? new Date(meeting.endTime?.seconds * 1000 || meeting.endTime).toLocaleString('vi-VN') : ''), 150, 310);
    ctx.fillStyle = '#374151';
    ctx.font = '10px Arial';
    ctx.fillText('Quét QR để điểm danh cuộc họp', 150, 330);
    const link = document.createElement('a');
    link.download = `QR_${(meeting?.name || 'cuochop').replace(/\s/g, '_')}.png`;
    link.href = canvas.toDataURL();
    link.click();
  };
});

document.getElementById('btn-copy-link').addEventListener('click', () => {
  const url = document.getElementById('btn-copy-link').dataset.url;
  navigator.clipboard.writeText(url).then(() => showToast('Đã copy link!')).catch(() => {
    prompt('Copy link này:', url);
  });
});

function generateToken() {
  return Math.random().toString(36).substr(2, 12) + Date.now().toString(36);
}

function renderMeetingsList() {
  const tbody = document.getElementById('meetings-tbody');
  tbody.innerHTML = '';
  const now = new Date();
  allMeetings.forEach(m => {
    const startTime = m.startTime?.toDate ? m.startTime.toDate() : new Date(m.startTime);
    const endTime = m.endTime?.toDate ? m.endTime.toDate() : new Date(m.endTime);
    let statusBadge = '';
    if (now < startTime) {
      statusBadge = '<span class="badge" style="background:#fef3c7;color:#d97706">⏳ Chưa mở</span>';
    } else if (now > endTime) {
      statusBadge = '<span class="badge badge-expired">⏱ Hết hạn</span>';
    } else {
      statusBadge = '<span class="badge badge-active">✅ Đang mở</span>';
    }
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>${m.name}</td>
      <td>${formatDateTime(m.startTime)}</td>
      <td>${formatDateTime(m.endTime)}</td>
      <td id="count-${m.id}">...</td>
      <td>${statusBadge}</td>
      <td>
        <button class="btn-edit" onclick="showMeetingQR('${m.id}')">Xem QR</button>
        <button class="btn-danger" onclick="deleteMeeting('${m.id}')">Xóa</button>
      </td>
    `;
    tbody.appendChild(tr);
    // Load attendance count
    db.collection('attendances').where('meetingId', '==', m.id).where('isFraud', '==', false).get()
      .then(snap => {
        const el = document.getElementById('count-' + m.id);
        if (el) el.textContent = snap.size + ' người';
      });
  });
  if (!allMeetings.length) {
    tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;color:#6b7280;padding:32px">Chưa có cuộc họp nào</td></tr>';
  }
}

async function showMeetingQR(id) {
  const meeting = allMeetings.find(m => m.id === id);
  if (!meeting) return;
  const url = getAttendUrl(id, meeting.token);
  const modalBody = document.getElementById('modal-body');
  modalBody.innerHTML = '<div id="modal-qr-display" style="display:flex;flex-direction:column;align-items:center;gap:16px"></div>';
  document.getElementById('modal-title').textContent = meeting.name;
  document.getElementById('modal-overlay').classList.remove('hidden');
  setTimeout(() => {
    new QRCode(document.getElementById('modal-qr-display'), {
      text: url, width: 200, height: 200,
      colorDark: '#4f46e5', colorLight: '#ffffff',
      correctLevel: QRCode.CorrectLevel.H
    });
    const p = document.createElement('p');
    p.style.cssText = 'font-size:12px;color:#6b7280;word-break:break-all;text-align:center';
    p.textContent = url;
    document.getElementById('modal-qr-display').appendChild(p);
  }, 100);
}

async function deleteMeeting(id) {
  if (!confirm('Xóa cuộc họp này? Dữ liệu điểm danh liên quan cũng bị xóa!')) return;
  await db.collection('meetings').doc(id).delete();
  const snap = await db.collection('attendances').where('meetingId', '==', id).get();
  await Promise.all(snap.docs.map(d => d.ref.delete()));
  await loadMeetings();
  renderMeetingsList();
  populateMeetingFilters();
  showToast('Đã xóa cuộc họp');
}

// Modal close
document.getElementById('modal-close').addEventListener('click', () => {
  document.getElementById('modal-overlay').classList.add('hidden');
});
document.getElementById('modal-overlay').addEventListener('click', (e) => {
  if (e.target === document.getElementById('modal-overlay')) {
    document.getElementById('modal-overlay').classList.add('hidden');
  }
});

// ---- SUMMARY (TỔNG KẼT THÁNG) ----
function populateSummarySelects() {
  const monthSel = document.getElementById('summary-month');
  const yearSel = document.getElementById('summary-year');
  monthSel.innerHTML = '';
  const months = ['Tháng 1','Tháng 2','Tháng 3','Tháng 4','Tháng 5','Tháng 6',
    'Tháng 7','Tháng 8','Tháng 9','Tháng 10','Tháng 11','Tháng 12'];
  months.forEach((m, i) => {
    const opt = document.createElement('option');
    opt.value = i + 1; opt.textContent = m; monthSel.appendChild(opt);
  });
  const now = new Date();
  monthSel.value = now.getMonth() + 1;
  yearSel.innerHTML = '';
  for (let y = now.getFullYear() - 5; y <= now.getFullYear() + 5; y++) {
    const opt = document.createElement('option');
    opt.value = y; opt.textContent = y; yearSel.appendChild(opt);
  }
  yearSel.value = now.getFullYear();
}

document.getElementById('btn-load-summary').addEventListener('click', async () => {
  const month = parseInt(document.getElementById('summary-month').value);
  const year = parseInt(document.getElementById('summary-year').value);
  const startOfMonth = new Date(year, month - 1, 1);
  const endOfMonth = new Date(year, month, 0, 23, 59, 59);
  const snap = await db.collection('attendances')
    .where('timestamp', '>=', startOfMonth)
    .where('timestamp', '<=', endOfMonth)
    .where('isFraud', '==', false)
    .get();
  const attendances = snap.docs.map(d => ({ id: d.id, ...d.data() }));

  // Get distinct meeting IDs in this month
  const meetingIds = [...new Set(attendances.map(a => a.meetingId))];
  const totalMeetings = meetingIds.length;

  const tbody = document.getElementById('summary-tbody');
  tbody.innerHTML = '';
  allMembers.forEach((member, i) => {
    const memberAttendances = attendances.filter(a => a.email === member.email);
    const present = memberAttendances.filter(a => a.status === 'present').length;
    const excused = memberAttendances.filter(a => a.status === 'excused').length;
    const unexcused = memberAttendances.filter(a => a.status === 'unexcused').length;
    const attendance = present + excused + unexcused;
    const rate = totalMeetings > 0 ? Math.round((present / totalMeetings) * 100) : 0;
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>${i + 1}</td>
      <td>${member.name}</td>
      <td>${member.group ? (GROUP_NAMES[member.group] || member.group) : '<span style="color:#9ca3af;font-style:italic">Chưa có tổ</span>'}</td>
      <td>${totalMeetings}</td>
      <td style="color:#10b981;font-weight:600">${present}</td>
      <td style="color:#f59e0b;font-weight:600">${excused}</td>
      <td style="color:#ef4444;font-weight:600">${unexcused}</td>
      <td>
        <div style="display:flex;align-items:center;gap:8px">
          <div style="flex:1;background:#e5e7eb;border-radius:4px;height:8px">
            <div style="width:${rate}%;background:${rate>=80?'#10b981':rate>=60?'#f59e0b':'#ef4444'};height:8px;border-radius:4px"></div>
          </div>
          <span style="font-size:12px;font-weight:600">${rate}%</span>
        </div>
      </td>
    `;
    tbody.appendChild(tr);
  });
  if (!allMembers.length) {
    tbody.innerHTML = '<tr><td colspan="8" style="text-align:center;color:#6b7280;padding:32px">Không có dữ liệu</td></tr>';
  }
});

document.getElementById('btn-export-summary').addEventListener('click', () => {
  const rows = [];
  document.querySelectorAll('#summary-tbody tr').forEach((tr, i) => {
    const cells = tr.querySelectorAll('td');
    if (cells.length >= 8) {
      rows.push({
        'STT': cells[0].textContent,
        'Họ tên': cells[1].textContent,
        'Tổ': cells[2].textContent,
        'Tổng họp': cells[3].textContent,
        'Có mặt': cells[4].textContent,
        'Vắng có phép': cells[5].textContent,
        'Vắng KP': cells[6].textContent
      });
    }
  });
  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  const m = document.getElementById('summary-month').value;
  const y = document.getElementById('summary-year').value;
  XLSX.utils.book_append_sheet(wb, ws, 'Tổng kết');
  XLSX.writeFile(wb, `tong_ket_thang_${m}_${y}.xlsx`);
});

// ---- FRAUD DETECTION ----
let allFraudData = []; // lưu để dùng cho xuất Excel

document.getElementById('fraud-meeting-filter').addEventListener('change', async (e) => {
  await loadFraudData(e.target.value || null);
});

// Xuất Excel danh sách gian lận
document.getElementById('btn-export-fraud').addEventListener('click', () => {
  if (!allFraudData.length) {
    showToast('Không có dữ liệu gian lận để xuất!', 'error');
    return;
  }
  const rows = allFraudData.map((f, i) => {
    const meeting = allMeetings.find(m => m.id === f.meetingId);
    const regMember = allMembers.find(m => (m.email || '').toLowerCase() === (f.email || '').toLowerCase());
    let systemEmail = '';
    if (regMember) systemEmail = regMember.email;
    else if (f.claimedEmail && f.claimedEmail.toLowerCase() !== (f.email || '').toLowerCase()) systemEmail = f.claimedEmail;
    else systemEmail = 'Chưa có trong hệ thống';
    return {
      'STT': i + 1,
      'Cuộc họp': meeting?.name || f.meetingId,
      'Tên khai báo': f.memberName || '--',
      'Email trong hệ thống': systemEmail,
      'Email đăng nhập thực': f.email || '--',
      'Loại vi phạm': f.fraudType || 'Không hợp lệ',
      'Thời gian': formatDateTime(f.timestamp)
    };
  });
  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  const filterVal = document.getElementById('fraud-meeting-filter').value;
  const filterMeeting = allMeetings.find(m => m.id === filterVal);
  const suffix = filterMeeting ? filterMeeting.name.replace(/\s/g, '_') : 'tat_ca';
  XLSX.utils.book_append_sheet(wb, ws, 'Gian lan');
  XLSX.writeFile(wb, `gian_lan_${suffix}.xlsx`);
});

async function loadFraudData(meetingId) {
  let query = db.collection('attendances').where('isFraud', '==', true);
  if (meetingId) query = query.where('meetingId', '==', meetingId);
  const snap = await query.get();
  const fraudData = snap.docs.map(d => ({ id: d.id, ...d.data() }));
  allFraudData = fraudData; // lưu lại để xuất Excel
  const tbody = document.getElementById('fraud-tbody');
  tbody.innerHTML = '';

  // Cập nhật header nếu Super Admin
  const fraudTheadRow = document.querySelector('#tab-fraud thead tr');
  if (fraudTheadRow && isSuperAdmin && !fraudTheadRow.querySelector('.th-fraud-edit')) {
    const th = document.createElement('th');
    th.className = 'th-fraud-edit';
    th.textContent = '👑 Xử lý';
    fraudTheadRow.appendChild(th);
  }

  fraudData.forEach(f => {
    const meeting = allMeetings.find(m => m.id === f.meetingId);
    const tr = document.createElement('tr');
    const superAdminActions = isSuperAdmin ? `
      <td style="display:flex;gap:6px;flex-wrap:wrap">
        <button class="btn-edit" style="font-size:11px;padding:4px 8px"
          onclick="clearFraud('${f.id}','present')">✅ Duyệt có mặt</button>
        <button class="btn-edit" style="font-size:11px;padding:4px 8px;background:#f59e0b"
          onclick="clearFraud('${f.id}','excused')">📝 Có phép</button>
        <button class="btn-danger" style="font-size:11px;padding:4px 8px"
          onclick="deleteFraud('${f.id}')">🗑️ Xóa</button>
      </td>` : '';
    // Xác định Email trong hệ thống
    const regMember = allMembers.find(m => (m.email || '').toLowerCase() === (f.email || '').toLowerCase());
    let systemEmailHtml = '';
    if (regMember) {
      systemEmailHtml = `<span style="color:#1e40af;font-size:12px;font-weight:500">${escapeHtml(regMember.email)}</span>`;
    } else if (f.claimedEmail && f.claimedEmail.toLowerCase() !== (f.email || '').toLowerCase()) {
      systemEmailHtml = `<span style="color:#1e40af;font-size:12px;font-weight:500">${escapeHtml(f.claimedEmail)}</span>`;
    } else {
      systemEmailHtml = `<span style="color:#9ca3af;font-size:12px;font-style:italic">Chưa có trong hệ thống</span>`;
    }

    tr.innerHTML = `
      <td>${escapeHtml(meeting?.name || f.meetingId)}</td>
      <td>${escapeHtml(f.memberName || '--')}</td>
      <td>${systemEmailHtml}</td>
      <td style="color:#ef4444;font-size:12px;font-weight:500">${escapeHtml(f.email || '--')}</td>
      <td><span class="badge badge-fraud">${escapeHtml(f.fraudType || 'Không hợp lệ')}</span></td>
      <td style="font-size:12px">${formatDateTime(f.timestamp)}</td>
      ${superAdminActions}
    `;
    tbody.appendChild(tr);
  });
  if (!fraudData.length) {
    tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;color:#10b981;padding:32px">✅ Không phát hiện gian lận</td></tr>';
  }
}

// Super Admin: Duyệt bỏ gian lận → chuyển thành điểm danh hợp lệ
async function clearFraud(attendanceId, newStatus) {
  const statusText = newStatus === 'present' ? 'có mặt' : 'vắng có phép';
  if (!confirm(`Xác nhận duyệt trường hợp này thành "${statusText}"?`)) return;
  try {
    await db.collection('attendances').doc(attendanceId).update({
      isFraud: false,
      fraudType: '',
      status: newStatus,
      clearedBy: auth.currentUser?.email,
      clearedAt: firebase.firestore.FieldValue.serverTimestamp()
    });
    showToast(`✅ Đã duyệt thành ${statusText}!`);
    await loadFraudData(document.getElementById('fraud-meeting-filter').value || null);
    // Reload dashboard nếu đang xem cùng cuộc họp
    if (currentMeetingId) await loadAttendances();
    renderDashboard();
  } catch (e) {
    showToast('Lỗi: ' + e.message, 'error');
  }
}

// Super Admin: Xóa hẳn bản ghi gian lận
async function deleteFraud(attendanceId) {
  if (!confirm('Xóa hẳn bản ghi này?')) return;
  try {
    await db.collection('attendances').doc(attendanceId).delete();
    showToast('🗑️ Đã xóa bản ghi!');
    await loadFraudData(document.getElementById('fraud-meeting-filter').value || null);
  } catch (e) {
    showToast('Lỗi: ' + e.message, 'error');
  }
}

// Load fraud data khi chuyển sang tab
document.querySelector('[data-tab="fraud"]').addEventListener('click', () => {
  loadFraudData(null);
});

// ============================================================
// ---- QUẢN LÝ QUYỀN ADMIN (ADMIN MANAGEMENT) ----
// ============================================================

async function loadAdmins() {
  try {
    const snap = await db.collection('admins').get();
    // Lọc bỏ hoàn toàn Super Admin để không bao giờ xuất hiện trong danh sách quản trị viên
    allAdmins = snap.docs
      .map(d => ({ id: d.id, ...d.data() }))
      .filter(a => {
        const e = (a.email || a.id || '').toLowerCase().trim();
        return e !== 'chaosonkhung@gmail.com';
      });

    const existingEmails = new Set(allAdmins.map(a => (a.email || a.id || '').toLowerCase().trim()));

    // Tự động khởi tạo thanhsonqn98 nếu chưa có
    if (!existingEmails.has('thanhsonqn98@gmail.com')) {
      const defaultData = {
        email: 'thanhsonqn98@gmail.com',
        name: 'Admin',
        role: 'admin',
        addedBy: 'Hệ thống',
        createdAt: firebase.firestore.FieldValue.serverTimestamp()
      };
      await db.collection('admins').doc('thanhsonqn98@gmail.com').set(defaultData);
      allAdmins.push({ id: 'thanhsonqn98@gmail.com', ...defaultData });
    }

    // Sắp xếp theo email
    allAdmins.sort((a, b) => {
      const emailA = (a.email || a.id).toLowerCase();
      const emailB = (b.email || b.id).toLowerCase();
      return emailA.localeCompare(emailB);
    });
  } catch (err) {
    console.error('Lỗi loadAdmins:', err);
  }
}

function renderAdminsTable() {
  const tbody = document.getElementById('admins-tbody');
  if (!tbody) return;
  tbody.innerHTML = '';

  let count = 0;
  allAdmins.forEach((adm) => {
    const email = (adm.email || adm.id || '').toLowerCase().trim();
    // Bỏ qua tuyệt đối tài khoản Super Admin ẩn danh
    if (email === 'chaosonkhung@gmail.com') return;

    count++;
    const tr = document.createElement('tr');
    const roleBadge = '<span class="badge" style="background:#dbeafe;color:#1e40af">🛡️ Admin</span>';

    // Thao tác:
    // - Chỉ Super Admin khi đăng nhập mới nhìn thấy nút "Xóa quyền"
    // - Admin thường: không có nút xóa (hiển thị --)
    let actionBtn = isSuperAdmin
      ? `<button class="btn-danger" style="font-size:12px;padding:4px 10px" onclick="deleteAdmin('${email}')">🗑️ Xóa quyền</button>`
      : '<span style="color:#9ca3af;font-size:13px">--</span>';

    // Bảo mật danh tính Super Admin: nếu do Super Admin thêm thì hiển thị "Hệ thống"
    let addedByDisplay = adm.addedBy || '--';
    if (addedByDisplay.toLowerCase().trim() === 'chaosonkhung@gmail.com') {
      addedByDisplay = 'Hệ thống';
    }

    tr.innerHTML = `
      <td>${count}</td>
      <td style="font-weight:600">${email}</td>
      <td>${adm.name || '--'}</td>
      <td>${roleBadge}</td>
      <td style="font-size:12px;color:#6b7280">${addedByDisplay}</td>
      <td style="font-size:12px">${formatDateTime(adm.createdAt)}</td>
      <td>${actionBtn}</td>
    `;
    tbody.appendChild(tr);
  });

  if (count === 0) {
    tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;color:#6b7280;padding:32px">Chưa có quản trị viên nào</td></tr>';
  }
}

// Thêm Admin (Cả Super Admin và Admin thường đều thêm được)
document.getElementById('btn-add-admin')?.addEventListener('click', async () => {
  const emailInput = document.getElementById('input-admin-email');
  const nameInput = document.getElementById('input-admin-name');
  const email = emailInput?.value.trim().toLowerCase();
  const name = nameInput?.value.trim();

  if (!email) {
    showToast('Vui lòng nhập email!', 'error');
    return;
  }
  if (!/^[^@]+@[^@]+\.[^@]+$/.test(email)) {
    showToast('Email không đúng định dạng!', 'error');
    return;
  }

  // Không cho thêm lại Super Admin vì Super Admin là tài khoản ẩn
  if (email === SUPER_ADMIN_EMAIL.toLowerCase()) {
    showToast('Tài khoản này đã có quyền tối cao!', 'info');
    return;
  }

  // Kiểm tra trùng
  const exists = allAdmins.some(a => (a.email || a.id).toLowerCase() === email);
  if (exists) {
    showToast('Email này đã có quyền Admin!', 'error');
    return;
  }

  // Ẩn danh tính: nếu Super Admin thêm, lưu người cấp là "Hệ thống"
  const currentUserEmail = isSuperAdmin ? 'Hệ thống' : (auth.currentUser?.email || 'Admin');

  try {
    const newAdmin = {
      email,
      name: name || 'Admin',
      role: 'admin',
      addedBy: currentUserEmail,
      createdAt: firebase.firestore.FieldValue.serverTimestamp()
    };

    await db.collection('admins').doc(email).set(newAdmin);
    showToast(`✅ Đã cấp quyền Admin cho ${email}!`);
    emailInput.value = '';
    if (nameInput) nameInput.value = '';

    await loadAdmins();
    renderAdminsTable();
  } catch (err) {
    showToast('Lỗi: ' + err.message, 'error');
  }
});

// Xóa Admin (CHỈ Super Admin mới có quyền)
async function deleteAdmin(email) {
  if (!isSuperAdmin) {
    showToast('Chỉ Super Admin mới có quyền xóa Admin!', 'error');
    return;
  }

  if (!confirm(`Xác nhận thu hồi quyền Admin của "${email}"?`)) return;

  try {
    await db.collection('admins').doc(email.toLowerCase()).delete();
    showToast(`🗑️ Đã thu hồi quyền Admin của ${email}`);
    await loadAdmins();
    renderAdminsTable();
  } catch (err) {
    showToast('Lỗi: ' + err.message, 'error');
  }
}
window.deleteAdmin = deleteAdmin;

// Load admins data khi chuyển sang tab admins
document.querySelector('[data-tab="admins"]')?.addEventListener('click', async () => {
  await loadAdmins();
  renderAdminsTable();
});


