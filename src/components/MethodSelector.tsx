import { motion } from 'framer-motion';
import { type StegoMethod } from '../engine/stegoEngine';

interface Props {
    value: StegoMethod;
    onChange: (m: StegoMethod) => void;
    allowedMethods?: StegoMethod[];
}

const METHODS: Record<StegoMethod, { label: string; desc: string; icon: string }> = {
    auto: { label: 'Auto (Recommended)', desc: 'Optimal choice', icon: '🧠' },
    lsb: { label: 'Max Security (LSB)', desc: 'Modifies pixels', icon: '🛡️' },
    'lsb-rgba': { label: 'High Cap (RGBA)', desc: 'Uses alpha (+33%)', icon: '💎' },
    eof: { label: 'Max Capacity (EOF)', desc: 'Appends data. Fast.', icon: '🚀' },
    concat: { label: 'Camouflage (CONCAT)', desc: 'Renamable ZIP archive', icon: '🥷' }
};

export default function MethodSelector({ value, onChange, allowedMethods = ['auto', 'lsb', 'lsb-rgba', 'eof', 'concat'] }: Props) {
    return (
        <div className="method-selector-grid">
            {allowedMethods.map(m => {
                const option = METHODS[m];
                if (!option) return null;
                const isActive = value === m;
                return (
                    <motion.div
                        key={m}
                        className={`method-card ${isActive ? 'active' : ''}`}
                        onClick={() => onChange(m)}
                        whileHover={{ scale: 1.02 }}
                        whileTap={{ scale: 0.98 }}
                    >
                        <div className="method-icon">{option.icon}</div>
                        <div className="method-info">
                            <div className="method-label">{option.label}</div>
                            <div className="method-desc">{option.desc}</div>
                        </div>
                        {isActive && <div className="method-indicator" />}
                    </motion.div>
                );
            })}
        </div>
    );
}
