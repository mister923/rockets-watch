export default {
  id: '01-signup',
  dwell: [4],
  chapter: { num: 1, title: 'Team Portal', subtitle: 'Register, upload, submit' },
  url: '/signup',
  gate: true,
  readySelector: '.signup-type-grid',
  beats: [
    {
      vo: 'Everything starts with an email. Sign-in is passwordless — students pick their role, enter a one-time code, and they are in.',
      run: async ({ page, ui }) => {
        await ui.caption('Passwordless sign-in — no accounts to manage');
        // Sweep across the three role cards, spotlighting each in turn.
        await ui.glide('.signup-type-grid .signup-type:nth-child(1)');
        await ui.spotlight('.signup-type-grid .signup-type:nth-child(1)');
        await page.waitForTimeout(2300);
        await ui.glide('.signup-type-grid .signup-type:nth-child(2)');
        await ui.spotlight('.signup-type-grid .signup-type:nth-child(2)');
        await page.waitForTimeout(2300);
        await ui.glide('.signup-type-grid .signup-type:nth-child(3)');
        await ui.spotlight('.signup-type-grid .signup-type:nth-child(3)');
        await page.waitForTimeout(2600);
        await ui.spotlightOff();
      },
    },
  ],
};
