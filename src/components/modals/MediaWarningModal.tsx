import React from 'react';

interface MediaWarningModalProps {
    isOpen: boolean;
    onConfirm: () => void;
    onClose: () => void;
}

const MediaWarningModal: React.FC<MediaWarningModalProps> = ({ isOpen, onConfirm, onClose }) => {
    if (!isOpen) return null;
    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />
            <div className="bg-slate-900 border border-slate-700/60 rounded-2xl p-6 w-full max-w-sm relative z-10 shadow-2xl card-entry">
                <h3 className="text-xl font-bold text-white mb-4 text-center font-sans">提示</h3>
                <p className="text-slate-300 text-sm leading-relaxed mb-6 font-sans">
                    本功能可在设置中添加API接口，多接口可勾选，调用则随机生成，仅供娱乐，接口易坏，勿频繁操作。
                </p>
                <div className="flex justify-center mb-6">
                    <span className="text-[10px] text-slate-500 font-mono tracking-widest uppercase opacity-80 border border-slate-700/50 bg-slate-800/50 px-2 py-1 rounded-md">
                        Azu Random Generation
                    </span>
                </div>
                <div className="flex justify-center flex-col gap-3">
                    <button 
                        onClick={onConfirm}
                        className="w-full py-3 px-4 rounded-xl text-slate-900 font-bold bg-[var(--theme-color)] hover:brightness-110 transition-all text-sm shadow-lg shadow-[var(--theme-color)]/20"
                    >
                        继续执行
                    </button>
                    <button 
                        onClick={onClose}
                        className="w-full py-2 px-4 rounded-xl text-slate-400 font-bold hover:bg-slate-800 hover:text-slate-300 transition-colors text-sm"
                    >
                        取消
                    </button>
                </div>
            </div>
        </div>
    );
};

export default MediaWarningModal;
