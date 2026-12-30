import { screen } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'

/** Opens a dropdown and chooses, as a user would. The option may say more after the name. */
export async function pick(field: HTMLElement, option: string): Promise<void> {
  await userEvent.click(field)
  await userEvent.click(screen.getByRole('option', { name: (name) => name === option || name === `${option}, not possible yet` }))
}
