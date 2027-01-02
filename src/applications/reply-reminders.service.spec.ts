import { reminderMessage } from './reply-reminders.service.js';

const backend = { internship_id: '1', title: 'Backend Intern' };
const data = { internship_id: '2', title: 'Data Intern' };

describe('reminderMessage', () => {
  it('names the internship when all applications are for the same one', () => {
    expect(reminderMessage([backend])).toBe(
      '1 application for "Backend Intern" has waited at least 7 days for your reply.',
    );
    expect(reminderMessage([backend, backend])).toBe(
      '2 applications for "Backend Intern" have waited at least 7 days for your reply.',
    );
  });

  it('names the oldest one when there are several internships', () => {
    expect(reminderMessage([data, backend, data])).toBe(
      '3 applications have waited at least 7 days for your reply. The oldest is for "Data Intern".',
    );
  });
});
