import { test, expect } from '@playwright/test';

test('App should load and display main navigation', async ({ page }) => {
    await page.goto('/');

    // Check title
    await expect(page.locator('h1.app-logo')).toHaveText('PixelVault');

    // Check subtext
    await expect(page.getByText('Advanced steganography')).toBeVisible();

    // Check navigation tabs
    const tabs = ['Hide', 'Text', 'Audio', 'Extract', 'Analyze'];
    for (const tab of tabs) {
        await expect(page.getByRole('button', { name: tab })).toBeVisible();
    }

    // Navigate to Analyze View
    await page.getByRole('button', { name: 'Analyze' }).click();
    await expect(page.getByText('Analyze File')).toBeVisible();
});
