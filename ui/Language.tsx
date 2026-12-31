import {useSyncExternalStore} from 'react'
import {subscribe,locale} from './i18n'
import './language.css'
export function useLocale(){return useSyncExternalStore(subscribe,locale)}
