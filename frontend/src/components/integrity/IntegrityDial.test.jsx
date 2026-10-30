import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { LocaleProvider } from '../../contexts/LocaleContext';
import { IntegrityDial } from './IntegrityDial';

// The dial is the score's visual contract: tier color by band, the score
// number, the definition version — and it renders inside the app (locale
// context present).

const renderDial = (score, version = 1) =>
    render(
        <MemoryRouter>
            <LocaleProvider>
                <IntegrityDial score={score} version={version} />
            </LocaleProvider>
        </MemoryRouter>
    );

describe('IntegrityDial', () => {
    it('renders the score and version', () => {
        renderDial(93);
        expect(screen.getByLabelText('Integrity score 93 of 100')).toBeInTheDocument();
        expect(screen.getByText('v1')).toBeInTheDocument();
    });

    it('labels the tier: good ≥ 80, fair ≥ 50, poor below', () => {
        const { unmount: u1 } = renderDial(93);
        expect(screen.getByText('Good')).toBeInTheDocument();
        u1();

        const { unmount: u2 } = renderDial(65);
        expect(screen.getByText('Fair')).toBeInTheDocument();
        u2();

        renderDial(30);
        expect(screen.getByText('Poor')).toBeInTheDocument();
    });
});
