import { render, screen, fireEvent } from '@testing-library/react-native';
import i18n from '../../../lib/i18n';
import { Input } from '../../../components/ui/Input';

/**
 * `label` is optional, so a bare `accessibilityLabel={label}` left the text
 * field with no accessible name whenever a caller passed neither `label` nor
 * `accessibilityLabel`. The shared wrapper owns that contract; every render
 * must end up with a non-empty accessible name and a caller must still be able
 * to override it.
 */
describe('Input accessibility label', () => {
  it('falls back to a defined label when rendered without a label', async () => {
    await render(<Input />);
    const fallback = i18n.t('accessibility.common.textInput');
    const input = screen.getByLabelText(fallback);

    expect(fallback.length).toBeGreaterThan(0);
    expect(input.props.accessibilityLabel).toBe(fallback);
  });

  it('uses the visible label as the accessible name', async () => {
    await render(<Input label="Correo electrónico" />);
    expect(screen.getByLabelText('Correo electrónico').props.accessibilityLabel).toBe(
      'Correo electrónico'
    );
  });

  it('lets a caller override the accessible name', async () => {
    await render(<Input label="Correo" accessibilityLabel="Email address" />);
    expect(screen.getByLabelText('Email address')).toBeTruthy();
    expect(screen.queryByLabelText('Correo')).toBeNull();
  });

  it('falls back to the placeholder before the generic label', async () => {
    await render(<Input placeholder="Buscar..." />);
    expect(screen.getByLabelText('Buscar...')).toBeTruthy();
  });

  it('keeps the rest of the TextInput props and the error message intact', async () => {
    const onChangeText = jest.fn();
    await render(
      <Input label="Peso" value="60" onChangeText={onChangeText} error="Requerido" multiline />
    );
    const input = screen.getByLabelText('Peso');

    expect(input.props.value).toBe('60');
    expect(input.props.onChangeText).toBe(onChangeText);
    expect(input.props.multiline).toBe(true);
    expect(screen.getByText('Requerido')).toBeTruthy();
    expect(screen.getByText('Peso')).toBeTruthy();

    await fireEvent.changeText(input, '70');
    expect(onChangeText).toHaveBeenCalledWith('70');
  });
});
