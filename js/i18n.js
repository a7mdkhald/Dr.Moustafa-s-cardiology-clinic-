// English / Arabic strings. Medical terms and drug names stay in English in both.

const STRINGS = {
  en: {
    app_name: 'Clinic', home: 'Home', new_patient: 'New patient', staff: 'Staff', account: 'Account', logout: 'Log out',
    language: 'العربية', loading: 'Loading…', save: 'Save', saving: 'Saving…', cancel: 'Cancel', edit: 'Edit', delete: 'Delete',
    confirm_delete: 'Tap again to delete', back: 'Back', add: 'Add', remove: 'Remove', close: 'Close', yes: 'Yes', no: 'No',
    optional: 'optional', required: 'required', none: 'None', all: 'All', print: 'Print', search: 'Search', retry: 'Retry',
    network_error: 'Cannot reach the clinic server. Check the internet connection.',
    saved: 'Saved', deleted: 'Deleted',

    // connection / setup / login
    api_title: 'Connect to the clinic server', api_hint: 'Paste the API address from the GitHub Action summary (https://clinic-api….workers.dev).',
    api_url: 'API address', connect: 'Connect', api_bad: 'The server did not answer. Check the address.',
    setup_title: 'First-time setup', setup_hint: 'Create the doctor\'s account. This screen only appears once.',
    setup_token: 'Setup token (the SETUP_TOKEN secret on GitHub)', full_name: 'Full name', username: 'Username', password: 'Password',
    password_hint: 'At least 8 characters', create_account: 'Create account',
    login_title: 'Log in', login: 'Log in', welcome: 'Welcome, {name}',

    // home
    search_placeholder: 'Search by name, file number or phone…  (press / to focus)',
    recent_patients: 'Recently updated patients', results: 'Results', no_results: 'No patients found.',
    seen_today: 'Seen today', due_today: 'Due back today', nobody: 'Nobody yet.',
    file_no: 'File no.', name: 'Name', phone: 'Phone', age: 'Age', sex: 'Sex', last_visit: 'Last visit', next_visit: 'Next visit',
    male: 'Male', female: 'Female', years: 'y',

    // patient form
    edit_patient: 'Edit patient', phone2: 'Second phone', birth_date: 'Date of birth', age_years: 'Age (years)',
    use_age: 'I only know the age', use_birth_date: 'I know the date of birth', estimated: 'estimated',
    address: 'Address', allergies: 'Allergies', notes: 'Notes', file_no_auto: 'File no. (leave empty for automatic)',
    duplicate_title: 'Possible duplicate', duplicate_open: 'Open existing file', register_anyway: 'Register anyway',
    patient_saved: 'Patient saved', delete_patient: 'Delete patient',

    // patient file
    patient_file: 'Patient file', new_visit: 'New visit', upload_files: 'Upload card images', problems: 'Problem list',
    add_problem: 'Add problem', resolve: 'Resolve', reactivate: 'Reactivate', resolved: 'resolved',
    current_meds: 'Current medications', since: 'since', visits: 'Visits', no_visits: 'No visits yet.',
    investigations: 'Investigations', files: 'Card images & files', no_files: 'No files yet.',
    bp_trend: 'Blood pressure trend', history: 'Change history', visit_dates: 'Visit dates',
    uploading: 'Uploading {n} file(s)…', uploaded: 'Uploaded', caption: 'Caption', page: 'Page',
    kind_old_card: 'Old card', kind_report: 'Report', kind_image: 'Image', kind_other: 'Other',
    allergy_badge: 'Allergy: {a}',

    // visit
    visit: 'Visit', edit_visit: 'Edit visit', visit_date: 'Visit date', visit_type: 'Type',
    type_new: 'New', type_follow_up: 'Follow-up', type_consult: 'Consultation', type_old_record: 'Old record',
    vitals: 'Vitals', bp: 'BP', pulse: 'Pulse', weight: 'Weight (kg)', spo2: 'SpO₂ %',
    complaint: 'Complaint', examination: 'Examination', assessment: 'Assessment / diagnosis', plan: 'Plan',
    prescription: 'Prescription', drug: 'Drug', dose: 'Dose', frequency: 'Frequency', duration: 'Duration',
    instructions: 'Instructions', status: 'Status', add_drug: '+ Add drug', copy_last_rx: 'Copy last prescription',
    copied_rx: 'Copied {n} drug(s) from the last prescription', no_last_rx: 'No previous prescription',
    rx_new: 'New', rx_continued: 'Continued', rx_changed: 'Changed', rx_stopped: 'Stopped',
    add_investigation: '+ Add investigation', inv_type: 'Type', inv_name: 'Test', result: 'Result', unit: 'Unit',
    inv_lab: 'Lab', inv_echo: 'Echo', inv_ecg: 'ECG', inv_imaging: 'Imaging', inv_other: 'Other',
    save_print: 'Save & print', in_1w: '+1 week', in_2w: '+2 weeks', in_1m: '+1 month', in_3m: '+3 months',
    visit_saved: 'Visit saved', ctrl_s: 'Ctrl+S to save',

    // staff / account
    staff_title: 'Staff accounts', role: 'Role', role_doctor: 'Doctor', role_reception: 'Assistant', active: 'Active',
    deactivate: 'Deactivate', activate: 'Activate', reset_password: 'Reset password', new_password: 'New password',
    add_staff: 'Add staff member', change_password: 'Change my password', current_password: 'Current password',
    password_changed: 'Password changed', storage: 'Storage', database: 'Database', images: 'Images',
    of_free: '{used} of {limit} free', patients_count: 'Patients', visits_count: 'Visits', files_count: 'Files',

    // print
    rx_print_title: 'Prescription', patient: 'Patient', date: 'Date', signature: 'Signature',

    // today's list
    today_list: "Today's list", list_for: 'List for', today_empty: 'No one on the list for this day.',
    status_scheduled: 'Expected', status_arrived: 'Waiting', status_done: 'Done', status_cancelled: 'Cancelled',
    mark_arrived: '✓ Arrived', mark_done: '✓ Done', undo: '↺ Undo', cancel_appt: 'Cancel', restore: 'Restore',
    add_today: '+ Today', added_today: "Added to today's list", start_visit: 'Start visit', open_visit: 'Open',
    next_appt: 'Next appointment', today_status: 'Today', arrived_time: 'arrived {t}', done_time: 'done {t}',
    walk_in: 'walk-in',
    // investigation files
    attach: '📎 Attach', n_files: '{n} file(s)', files_selected: '{n} to upload', uploading_short: 'Uploading…',

    // roles & booking (v3)
    diagnosis: 'Diagnosis', diagnosis_hint: 'Anything about the patient: diagnosis, chronic diseases, allergies, notes…',
    registered_on: 'Registration date', registered_by: 'Registered {d} by {u}', registered_on_only: 'Registered {d}',
    add_today_now: "Add to today's list (the patient is here now)",
    book: 'Book appointment', book_short: 'Book', booked: 'Appointment booked', arrived_now: 'The patient is here now',
    note: 'Note', choose_patient: 'Patient', search_patient_ph: 'Name, file number or phone…', change: 'Change',
    requested_title: 'Follow-ups requested by the doctor', requested_by_doctor: 'Doctor asked for a follow-up on {d}',
    upcoming: 'Upcoming appointments', no_upcoming: 'No upcoming appointments.',
    prev_day: 'Previous day', next_day: 'Next day', go_today: 'Today', patients: 'Patients',
    queue_title: 'Patients today', requested_followup: 'Requested follow-up', requested_followup_hint: 'The assistant will book this appointment',
    err_assistant_only: 'Appointments are booked by the assistant', err_password_self_only: 'Each person changes their own password from “Account”',
    password_own_hint: 'Each staff member changes their own password from “Account”.',

    // v4
    take_photo: 'Take photo', capture: 'Capture', use_photos: 'Upload {n} photo(s)', from_device: 'From device',
    camera_hint: 'Hold the card or the screen flat and fill the frame. Press Space or "Capture" for each photo.',
    carried_over: 'from yesterday', past_visits: 'Past visits', no_past_visits: 'First visit — no previous visits.',
    systolic: 'Systolic', diastolic: 'Diastolic', bpm: 'bpm', mmhg: 'mmHg', spo2_trend: 'SpO₂', latest: 'Latest',
    vital_bp: 'BP', vital_pulse: 'Pulse', vital_spo2: 'SpO₂', vital_weight: 'Weight',
  },
  ar: {
    app_name: 'العيادة', home: 'الرئيسية', new_patient: 'مريض جديد', staff: 'الموظفين', account: 'حسابي', logout: 'خروج',
    language: 'English', loading: 'جارٍ التحميل…', save: 'حفظ', saving: 'جارٍ الحفظ…', cancel: 'إلغاء', edit: 'تعديل', delete: 'حذف',
    confirm_delete: 'اضغط مرة أخرى للحذف', back: 'رجوع', add: 'إضافة', remove: 'إزالة', close: 'إغلاق', yes: 'نعم', no: 'لا',
    optional: 'اختياري', required: 'مطلوب', none: 'لا يوجد', all: 'الكل', print: 'طباعة', search: 'بحث', retry: 'إعادة المحاولة',
    network_error: 'تعذر الاتصال بخادم العيادة. تأكد من الإنترنت.',
    saved: 'تم الحفظ', deleted: 'تم الحذف',

    api_title: 'الاتصال بخادم العيادة', api_hint: 'الصق عنوان الـ API من ملخص GitHub Action (https://clinic-api….workers.dev).',
    api_url: 'عنوان الـ API', connect: 'اتصال', api_bad: 'الخادم لم يستجب. تأكد من العنوان.',
    setup_title: 'الإعداد لأول مرة', setup_hint: 'أنشئ حساب الطبيب. تظهر هذه الشاشة مرة واحدة فقط.',
    setup_token: 'رمز الإعداد (SETUP_TOKEN في GitHub)', full_name: 'الاسم بالكامل', username: 'اسم المستخدم', password: 'كلمة المرور',
    password_hint: '8 أحرف على الأقل', create_account: 'إنشاء الحساب',
    login_title: 'تسجيل الدخول', login: 'دخول', welcome: 'أهلاً، {name}',

    search_placeholder: 'ابحث بالاسم أو رقم الملف أو التليفون…  (اضغط / للبحث)',
    recent_patients: 'آخر المرضى المحدَّثين', results: 'النتائج', no_results: 'لا يوجد مرضى مطابقون.',
    seen_today: 'كشف اليوم', due_today: 'مواعيد اليوم', nobody: 'لا أحد حتى الآن.',
    file_no: 'رقم الملف', name: 'الاسم', phone: 'التليفون', age: 'السن', sex: 'النوع', last_visit: 'آخر زيارة', next_visit: 'الزيارة القادمة',
    male: 'ذكر', female: 'أنثى', years: 'سنة',

    edit_patient: 'تعديل بيانات المريض', phone2: 'تليفون آخر', birth_date: 'تاريخ الميلاد', age_years: 'السن (بالسنوات)',
    use_age: 'أعرف السن فقط', use_birth_date: 'أعرف تاريخ الميلاد', estimated: 'تقريبي',
    address: 'العنوان', allergies: 'حساسية', notes: 'ملاحظات', file_no_auto: 'رقم الملف (اتركه فارغاً للترقيم التلقائي)',
    duplicate_title: 'ربما المريض مسجل من قبل', duplicate_open: 'فتح الملف الموجود', register_anyway: 'تسجيل على أي حال',
    patient_saved: 'تم حفظ المريض', delete_patient: 'حذف المريض',

    patient_file: 'ملف المريض', new_visit: 'زيارة جديدة', upload_files: 'رفع صور الكارت', problems: 'الأمراض المزمنة',
    add_problem: 'إضافة', resolve: 'تم الشفاء', reactivate: 'إعادة تفعيل', resolved: 'منتهية',
    current_meds: 'العلاج الحالي', since: 'منذ', visits: 'الزيارات', no_visits: 'لا توجد زيارات بعد.',
    investigations: 'الفحوصات', files: 'صور الكارت والملفات', no_files: 'لا توجد ملفات بعد.',
    bp_trend: 'منحنى الضغط', history: 'سجل التعديلات', visit_dates: 'تواريخ الزيارات',
    uploading: 'جارٍ رفع {n} ملف…', uploaded: 'تم الرفع', caption: 'وصف', page: 'صفحة',
    kind_old_card: 'كارت قديم', kind_report: 'تقرير', kind_image: 'صورة', kind_other: 'أخرى',
    allergy_badge: 'حساسية: {a}',

    visit: 'زيارة', edit_visit: 'تعديل الزيارة', visit_date: 'تاريخ الزيارة', visit_type: 'النوع',
    type_new: 'كشف جديد', type_follow_up: 'متابعة', type_consult: 'استشارة', type_old_record: 'سجل قديم',
    vitals: 'العلامات الحيوية', bp: 'الضغط', pulse: 'النبض', weight: 'الوزن (كجم)', spo2: 'الأكسجين %',
    complaint: 'الشكوى', examination: 'الفحص', assessment: 'التشخيص', plan: 'الخطة',
    prescription: 'الروشتة', drug: 'الدواء', dose: 'الجرعة', frequency: 'التكرار', duration: 'المدة',
    instructions: 'تعليمات', status: 'الحالة', add_drug: '+ إضافة دواء', copy_last_rx: 'نسخ الروشتة السابقة',
    copied_rx: 'تم نسخ {n} دواء من الروشتة السابقة', no_last_rx: 'لا توجد روشتة سابقة',
    rx_new: 'جديد', rx_continued: 'مستمر', rx_changed: 'معدَّل', rx_stopped: 'موقوف',
    add_investigation: '+ إضافة فحص', inv_type: 'النوع', inv_name: 'الفحص', result: 'النتيجة', unit: 'الوحدة',
    inv_lab: 'تحليل', inv_echo: 'إيكو', inv_ecg: 'رسم قلب', inv_imaging: 'أشعة', inv_other: 'أخرى',
    save_print: 'حفظ وطباعة', in_1w: '+أسبوع', in_2w: '+أسبوعين', in_1m: '+شهر', in_3m: '+3 شهور',
    visit_saved: 'تم حفظ الزيارة', ctrl_s: 'Ctrl+S للحفظ',

    staff_title: 'حسابات الموظفين', role: 'الدور', role_doctor: 'طبيب', role_reception: 'المساعدة', active: 'نشط',
    deactivate: 'إيقاف', activate: 'تفعيل', reset_password: 'تغيير كلمة المرور', new_password: 'كلمة المرور الجديدة',
    add_staff: 'إضافة موظف', change_password: 'تغيير كلمة المرور الخاصة بي', current_password: 'كلمة المرور الحالية',
    password_changed: 'تم تغيير كلمة المرور', storage: 'المساحة', database: 'قاعدة البيانات', images: 'الصور',
    of_free: '{used} من {limit} مجاناً', patients_count: 'المرضى', visits_count: 'الزيارات', files_count: 'الملفات',

    rx_print_title: 'روشتة', patient: 'المريض', date: 'التاريخ', signature: 'التوقيع',

    today_list: 'قائمة اليوم', list_for: 'قائمة يوم', today_empty: 'لا يوجد أحد في قائمة هذا اليوم.',
    status_scheduled: 'لم يحضر بعد', status_arrived: 'في الانتظار', status_done: 'تم الكشف', status_cancelled: 'ملغي',
    mark_arrived: '✓ حضر', mark_done: '✓ تم', undo: '↺ تراجع', cancel_appt: 'إلغاء', restore: 'استرجاع',
    add_today: '+ اليوم', added_today: 'أُضيف إلى قائمة اليوم', start_visit: 'بدء الكشف', open_visit: 'فتح',
    next_appt: 'الموعد القادم', today_status: 'اليوم', arrived_time: 'حضر {t}', done_time: 'انتهى {t}',
    walk_in: 'بدون موعد',
    attach: '📎 إرفاق', n_files: '{n} ملف', files_selected: '{n} للرفع', uploading_short: 'جارٍ الرفع…',

    diagnosis: 'التشخيص', diagnosis_hint: 'أي معلومات عن المريض: التشخيص، الأمراض المزمنة، الحساسية، ملاحظات…',
    registered_on: 'تاريخ التسجيل', registered_by: 'سُجّل في {d} بواسطة {u}', registered_on_only: 'سُجّل في {d}',
    add_today_now: 'إضافة إلى قائمة اليوم (المريض موجود الآن)',
    book: 'حجز موعد', book_short: 'حجز', booked: 'تم حجز الموعد', arrived_now: 'المريض حضر الآن',
    note: 'ملاحظة', choose_patient: 'المريض', search_patient_ph: 'الاسم أو رقم الملف أو التليفون…', change: 'تغيير',
    requested_title: 'متابعات طلبها الطبيب', requested_by_doctor: 'الطبيب طلب متابعة يوم {d}',
    upcoming: 'المواعيد القادمة', no_upcoming: 'لا توجد مواعيد قادمة.',
    prev_day: 'اليوم السابق', next_day: 'اليوم التالي', go_today: 'اليوم', patients: 'المرضى',
    queue_title: 'مرضى اليوم', requested_followup: 'المتابعة المطلوبة', requested_followup_hint: 'المساعدة ستقوم بحجز الموعد',
    err_assistant_only: 'حجز المواعيد من اختصاص المساعدة', err_password_self_only: 'كل شخص يغيّر كلمة المرور الخاصة به من «حسابي»',
    password_own_hint: 'كل موظف يغيّر كلمة المرور الخاصة به من «حسابي».',

    take_photo: 'تصوير', capture: 'التقاط', use_photos: 'رفع {n} صورة', from_device: 'من الجهاز',
    camera_hint: 'ضع الكارت أو شاشة الإيكو أمام الكاميرا بحيث يملأ الإطار. اضغط مسافة أو «التقاط» لكل صورة.',
    carried_over: 'من أمس', past_visits: 'الزيارات السابقة', no_past_visits: 'أول زيارة — لا توجد زيارات سابقة.',
    systolic: 'الانقباضي', diastolic: 'الانبساطي', bpm: 'نبضة/د', mmhg: 'mmHg', spo2_trend: 'الأكسجين', latest: 'آخر قراءة',
    vital_bp: 'الضغط', vital_pulse: 'النبض', vital_spo2: 'الأكسجين', vital_weight: 'الوزن',

    err_bad_credentials: 'اسم المستخدم أو كلمة المرور غير صحيحة', err_too_many_attempts: 'محاولات كثيرة خاطئة. حاول بعد 15 دقيقة.',
    err_forbidden: 'ليس لديك صلاحية لهذا الإجراء', err_weak_password: 'كلمة المرور يجب أن تكون 8 أحرف على الأقل',
    err_session_expired: 'انتهت الجلسة، سجّل الدخول مرة أخرى', err_username_taken: 'اسم المستخدم مستخدم بالفعل',
    err_bad_current_password: 'كلمة المرور الحالية غير صحيحة', err_bad_setup_token: 'رمز الإعداد غير صحيح',
    err_cannot_lock_self: 'لا يمكنك إيقاف حسابك أو إلغاء صلاحية الطبيب عنه', err_too_large: 'الملف أكبر من 15 ميجا',
    err_unsupported_type: 'يُقبل فقط صور JPEG/PNG/WebP أو ملفات PDF', err_origin_not_allowed: 'هذا الموقع غير مسموح له باستخدام خادم العيادة',
  },
};

const KEY = 'clinic-lang';
let current = (() => { try { return localStorage.getItem(KEY) || 'ar'; } catch { return 'ar'; } })();
if (!STRINGS[current]) current = 'ar';

export const lang = () => current;

export function t(key, vars = {}) {
  const s = STRINGS[current][key] ?? STRINGS.en[key] ?? key;
  return s.replace(/\{(\w+)\}/g, (_, k) => (vars[k] ?? ''));
}

export function applyLang() {
  document.documentElement.lang = current;
  document.documentElement.dir = current === 'ar' ? 'rtl' : 'ltr';
}

export function toggleLang() {
  current = current === 'ar' ? 'en' : 'ar';
  try { localStorage.setItem(KEY, current); } catch { /* storage blocked */ }
  applyLang();
}
