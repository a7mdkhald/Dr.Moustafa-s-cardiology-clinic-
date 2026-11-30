// Public settings for the clinic web app — safe to commit (no secrets here).

// Address of the clinic API (shown in the GitHub Action summary after "Deploy clinic API").
// Example: 'https://clinic-api.your-name.workers.dev'
export const API_URL = '';

// Printed at the top of prescriptions. Edit freely.
export const CLINIC = {
  // Shown in the app's top bar and the browser tab.
  name: { en: 'Dr. Moustafa Darwish', ar: 'د. مصطفى درويش' },
  doctor: { en: 'Dr. Moustafa Darwish', ar: 'د. مصطفى درويش' },
  clinic: { en: 'Cardiology Clinic', ar: 'عيادة القلب والأوعية الدموية' },
  title: { en: 'Consultant Cardiologist', ar: 'استشاري أمراض القلب' },
  address: { en: '', ar: '' },
  phone: '',
  hours: { en: '', ar: '' },
};
