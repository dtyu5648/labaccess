import { createRoot } from 'react-dom/client';
import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css';
import './style.css';
import './contrast.css';
import { App } from './ui/App';
createRoot(document.getElementById('root')!).render(<App />);
