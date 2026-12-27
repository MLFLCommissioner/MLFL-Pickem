# A second look at the names the first check didn't settle, with spellings picked by hand.
import nm2,json,re,os,time
from names import SAY
N='''Hoecht|Hoyt
Okoye|Okoyay|Uhkoyay|Akoyay|Uh-koy-ay
Eboigbe|Ehboybay|Eboybay|Eh-boy-bay
Awuzie|Awoozyay|Uhwoozyay|Uh-wooz-yay
Boettcher|Betcher|Bettcher
Uiagalelei|Ooyongalehlay|Oo-ee-ong-guh-leh-lay|Oo-ee-onga-leh-lay|Weeongalehlay
Klare|Clare|Claire
Monangai|Monongguy|Muh-nong-guy|Monongeye|Muhnongeye
Egbuka|Ebooka|Ehbooka|Eh-boo-kuh
Perine|Peerine|Pee-rine|Peeryne
Flournoy|Flernoy|Flurnoy|Flernoi|Fler-noy
Pineiro|Pinyairo|Pinyero|Pin-yair-oh
Tavai|Tahvye|Tah-vye|Tahvy
Kacmarek|Kachmarek|Katchmarek|Catchmarek
Pegues|Pageeze|Puhgeeze|Puh-geez|Pagheez
Uche|Oochay|Oo-chay|Uchay
Epenesa|Eppanessa|Ep-uh-ness-uh|Epanessa
Obiazor|Obeeahzor|Oh-bee-ah-zor
Yeboah|Yuhboa|Yaboa|Yuh-boh-uh|Yebowa
DeJean|Dejeen|Duhjeen|Duh-jeen|Dajeen
Shough|Shuck|Shuk
Izien|Izzyen|Iz-ee-en|Izeeyen
Vele|Vellay|Vel-ay
Boutte|Bootie|Bootee|Bootey
Covey|Cuvvy|Cuvvey|Cuvee
Traore|Trahoray|Trah-or-ay|Tra-oray
Skattebo|Skattaboo|Skatteboo|Skat-uh-boo
Allgeier|Aljeer|Aljer|Al-jeer
Crumedy|Crummady|Crummedy
Fidone|Fidoan|Fih-doan
Brissett|Brissette|Briss-ett|Brisset
Mayer|Mayor
Surtain|Sirtan|Surtan|Sur-tan
Diaby|Deeahbee|Dee-ah-bee|Deeobby
Grupe|Groupie|Groopee
Pitre|Peetree
Nwangwu|Wongwoo|Wong-woo|Wawnwoo
TeSlaa|Tesla|Tessla
Zvada|Zuh-vah-dah|Zuhvahda|Zavada
Cuevas|Kwayvus|Kway-vus|Kwayvas
Fehoko|Fayhoko|Fay-ho-ko|Fayhohko
Kamara|Kamehra|Kuh-mair-uh|Kamaira|Kamerra
Farrell|Ferril|Fehril|Ferrell
Terrell|Terrill|Terrel|Tehrul
Sorrell|Sorrill|Sorral
Myers|Myerz|My-ers|Mires
Ivey|Ivy|Eyevee
Magee|McGee|Muh-gee
Mauigoa|Mowee-goh-uh|Mow-ee-go-uh|Mauwigoa
Faalele|Fah-ah-leh-leh|Fahalehleh|Fa-a-leh-leh
Savaiinaea|Suh-vye-nye-uh|Savyeenya|Suh-vye-ee-nye-uh
Nussmeier|Nussmyer|Nuss-myer|Nusmyer
Seumalo|Say-oo-mah-lo|Sayoomahlo|Sayumalo
Thuney|Thooney|Thoonie
Roush|Rowsh|Rousche|Raush
Butker|Butt-ker|Buttker
Berrios|Berreeohs|Buh-ree-ohs|Berreos
Tagovailoa|Tungovailoa|Tung-oh-vye-loh-uh|Tungoh-vai-loa
Smith-Njigba|Smith-Injigba|Smith-Enjigba
Diggs|Diggs
Onwuzurike|Ohnzereekay|Ohn-zer-ee-kay
Onyedim|Ohnyehdim|Oh-nyed-im
Lenoir|Lanoor|Luhnoor|Lenore
Jeanty|Jentee|Genty|Jenty
Nacua|Nakooa|Nuh-koo-uh|Nakoowa
Njoku|Nuh-joh-koo|Najoku|Injoku
Hampton|Hampton
Etienne@Saints|Aychen|Ay-chun|Aychun'''
W={'Etienne@Saints':'EY1 CH AH0 N','Farrell':'F EH1 R AH0 L','Terrell':'T EH1 R AH0 L','Sorrell':'S AO1 R AH0 L','Myers':'M AY1 ER0 Z','Ivey':'AY1 V IY0','Magee':'M AH0 G IY1','Mauigoa':'M AW2 IY0 G OW1 AH0','Faalele':'F AA2 AH0 L EH1 L EH0','Savaiinaea':'S AH0 V AY2 IY0 N AY1 AH0','Nussmeier':'N AH1 S M AY2 ER0','Seumalo':'S EY2 UW0 M AA1 L OW0','Thuney':'TH UW1 N IY0','Roush':'R AW1 SH','Butker':'B AH1 T K ER0','Berrios':'B EH0 R IY1 OW0 S','Diggs':'D IH1 G Z','Hampton':'HH AE1 M P T AH0 N'}
def go(run,v):
    k,n=map(int,v.split('of')); L=[l.split('|') for l in N.split('\n')][k-1::n]
    J={l[0]:(W.get(l[0]) or SAY[l[0]],[l[0].split('@')[0]]+l[1:]) for l in L}; nm2.settle(J,v)
